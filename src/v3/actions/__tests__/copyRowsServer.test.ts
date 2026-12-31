jest.mock('@/server-actions/v3/internal/channelAccess', () => ({ requireV3ChannelEditAccess: jest.fn(), PG_INT4_MAX: 2_147_483_647 }));
jest.mock('@/server-actions/v3/internal/sharedPlanSource', () => ({ loadSharedPlanDetails: jest.fn() }));
jest.mock('@/server-actions/v3/plan/operations', () => ({ appendCopiedActivity: jest.fn(), runSaveField: jest.fn(), rollbackCopiedField: jest.fn() }));
jest.mock('@/lib/v3/fieldLock', () => ({ acquireFieldLock: jest.fn() }));

import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { loadSharedPlanDetails } from '@/server-actions/v3/internal/sharedPlanSource';
import { appendCopiedActivity, rollbackCopiedField, runSaveField, type SaveAttempt } from '@/server-actions/v3/plan/operations';
import type { SaveFieldResult } from '@/lib/v3/plan/types';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { applyCopyRows, previewCopyRows } from '../server/copyRows';
import { runAsCaller } from '@/auth0-hooks/server/callerSession';

const sourceName = 'MNL Sunday Service // December 13, 2026 // 9AM';
const targetName = 'MNL Sunday Service // December 13, 2026 // 11AM';
const actor = { personId: 42, displayName: 'Fixture Person' };
const row = (id: number, title: string, order: number, duration = 5) => ({
  id, title, order, duration, attributeValues: { DESCRIPTION: 'The source detail.' },
});
const source = [row(11, 'Huddle', 0), row(12, 'Sermon', 1, 45), row(13, 'Do not copy', 2)];
const target = [row(21, 'Sermon', 0, 42), row(22, 'Announcements', 1)];
const input = { sourceId: 1, targetId: 2, itemIds: [11, 12], includePeople: false };
const editGate = jest.mocked(requireV3ChannelEditAccess);
const load = jest.mocked(loadSharedPlanDetails);
const add = jest.mocked(appendCopiedActivity);
const save = jest.mocked(runSaveField);
const rollback = jest.mocked(rollbackCopiedField);
const release = Object.assign(jest.fn().mockResolvedValue(undefined), { renew: jest.fn().mockResolvedValue(true) });

type FixtureRow = { id: number; title: string; order: number; duration: number; attributeValues: Record<string, string> };
function fixtures(targetItems: FixtureRow[] = target, name = targetName, sourceItems: FixtureRow[] = source, columns = [{ id: 1, key: 'DESCRIPTION', name: 'Detail' }]) {
  load.mockImplementation(async (channelId) => ({
    loadedAt: '2026-12-13T01:00:00Z',
    details: {
      channelId,
      contentChannelTypeId: 13,
      name: channelId === 1 ? sourceName : name,
      columns,
      items: channelId === 1 ? sourceItems : targetItems,
    },
  }));
}

beforeEach(() => {
  jest.clearAllMocks();
  editGate.mockImplementation(async (id) => ({ allowed: true, session: {} as never, actor, channelName: id === 1 ? sourceName : targetName, canEdit: true }));
  jest.mocked(acquireFieldLock).mockResolvedValue(release);
  add.mockResolvedValue({ status: 'saved', itemId: 31, history: { recorded: true } });
  save.mockResolvedValue({ status: 'saved', itemId: 21, field: 'DURATION', value: '45', history: { recorded: true } });
  rollback.mockResolvedValue('restored');
  fixtures();
});

async function reviewed() {
  const result = await previewCopyRows(input);
  if (!result.success) throw new Error(result.error);
  return result.preview;
}

it('rejects self, cross-campus and unauthorized copies before reading an activity', async () => {
  expect(await previewCopyRows({ ...input, targetId: 1 })).toMatchObject({ success: false });
  editGate.mockResolvedValueOnce({ allowed: true, session: {} as never, actor, channelName: sourceName, canEdit: true })
    .mockResolvedValueOnce({ allowed: true, session: {} as never, actor, channelName: targetName.replace('MNL', 'BNE'), canEdit: true });
  expect(await previewCopyRows(input)).toMatchObject({ success: false });
  editGate.mockResolvedValueOnce({ allowed: false, error: 'Denied' });
  expect(await applyCopyRows({ ...input, fingerprint: 'a'.repeat(64), replaceFields: [] })).toMatchObject({ error: 'You cannot copy to this service.' });
  expect(load).not.toHaveBeenCalled();
  expect(add).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it('previews read-only and writes only the new row and opted-in matching field after confirmation', async () => {
  const preview = await reviewed();
  expect(preview.rows.map((row) => row.kind)).toEqual(['add', 'conflict']);
  expect(add).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  expect(await applyCopyRows({ ...input, fingerprint: preview.fingerprint, replaceFields: ['12:DURATION'] })).toEqual({ added: 1, updated: 1, failures: [] });
  expect(add).toHaveBeenCalledTimes(1);
  expect(add).toHaveBeenCalledWith({ channelId: 2, actor }, expect.arrayContaining([expect.objectContaining({ key: 'ACTIVITYTITLE', raw: 'Huddle' })]), expect.objectContaining({ title: 'huddle' }), expect.any(Function));
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith({ channelId: 2, actor }, { itemId: 21, field: 'DURATION', baseValue: '42', value: '45' }, expect.objectContaining({ title: 'sermon' }), {});
  expect(rollback).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalled();
});

it('does not replace unchecked values', async () => {
  const { fingerprint } = await reviewed();
  expect(await applyCopyRows({ ...input, fingerprint, replaceFields: [] })).toMatchObject({ added: 1, updated: 0 });
  expect(save).not.toHaveBeenCalled();
});

it('fails closed when reviewed content changes or an unreviewed field override is submitted', async () => {
  const { fingerprint } = await reviewed();
  expect(await applyCopyRows({ ...input, fingerprint, replaceFields: ['21:DURATION'] })).toMatchObject({ error: expect.stringMatching(/changed since preview/) });
  fixtures([row(21, 'Sermon', 0, 50), target[1]]);
  expect(await applyCopyRows({ ...input, fingerprint, replaceFields: ['12:DURATION'] })).toMatchObject({ error: expect.stringMatching(/changed since preview/) });
  expect(add).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});


describe('a row whose copy fails part way', () => {
  const notes = { id: 2, key: 'NOTES', name: 'Notes' };
  const columns = [{ id: 1, key: 'DESCRIPTION', name: 'Detail' }, notes];
  const twoRowSource: FixtureRow[] = [
    { ...row(12, 'Sermon', 0, 45), attributeValues: { DESCRIPTION: 'New detail', NOTES: 'New notes' } },
    { ...row(14, 'Announcements', 1, 9), attributeValues: {} },
  ];
  const twoRowTarget: FixtureRow[] = [
    { ...row(21, 'Sermon', 0, 42), attributeValues: { DESCRIPTION: '', NOTES: '' } },
    { ...row(22, 'Announcements', 1, 5), attributeValues: {} },
  ];
  const selection = { sourceId: 1, targetId: 2, itemIds: [12, 14], includePeople: false };
  const replaceFields = ['12:DURATION', '14:DURATION'];

  type Step = { result?: SaveFieldResult; attempt?: SaveAttempt; rockError?: string; throws?: Error };
  /** A write Rock confirmed, or (confirmed false) one that may have been sent and errored. */
  const landed = (key: string, kind: SaveAttempt['kind'], before: string, confirmed = true): SaveAttempt => ({ key, kind, before: { value: before }, confirmed });
  const saved = (itemId: number, field: string, history: Extract<SaveFieldResult, { status: 'saved' }>['history'] = { recorded: true }): SaveFieldResult => ({ status: 'saved', itemId, field, value: 'x', history });
  const conflict = (itemId: number, field: string): SaveFieldResult => ({ status: 'conflict', itemId, field, theirs: 'theirs', by: null });
  function script(...steps: Step[]) {
    const queue = [...steps];
    save.mockImplementation(async (_ctx, _input, _identity, trace) => {
      const step = queue.shift();
      if (!step) throw new Error('unexpected save');
      if (step.attempt && trace) trace.attempt = step.attempt;
      if (step.rockError && trace) trace.rockError = step.rockError;
      if (step.throws) throw step.throws;
      return step.result!;
    });
  }
  async function apply() {
    fixtures(twoRowTarget, targetName, twoRowSource, columns);
    const result = await previewCopyRows(selection);
    if (!result.success) throw new Error(result.error);
    return applyCopyRows({ ...selection, fingerprint: result.preview.fingerprint, replaceFields });
  }
  const duration = landed('DURATION', 'duration', '42');

  it('puts back the fields already saved when a later field conflicts, stops the row, and still copies the next row', async () => {
    script(
      { attempt: duration, result: saved(21, 'DURATION') },
      { result: conflict(21, 'DESCRIPTION') },
      { attempt: landed('DURATION', 'duration', '5'), result: saved(22, 'DURATION') },
    );
    const result = await apply();
    expect(result).toEqual({
      added: 0,
      updated: 1,
      failures: ['Sermon · Detail: Changed during copy; left untouched. This row was put back to how it was.'],
    });
    expect(save.mock.calls.map((call) => call[1].field)).toEqual(['DURATION', 'DESCRIPTION', 'DURATION']);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(rollback).toHaveBeenCalledWith({ channelId: 2, actor }, { itemId: 21, key: 'DURATION', kind: 'duration', written: '45', before: { value: '42' }, confirmed: true });
  });

  it('takes the row back, then stops the copy, when a later field fails in Rock', async () => {
    script(
      { attempt: duration, result: saved(21, 'DURATION') },
      { attempt: landed('DESCRIPTION', 'richText', '', false), result: { status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' } },
    );
    const result = await apply();
    expect(result).toMatchObject({ updated: 0, error: expect.stringMatching(/Could not finish this copy/) });
    expect(result.failures).toEqual(['Sermon · Detail: Failed to save changes to Rock. This row was put back to how it was.']);
    expect(rollback.mock.calls.map(([, write]) => write.key)).toEqual(['DESCRIPTION', 'DURATION']);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('takes the row back, then stops the copy, when a field is not authorized', async () => {
    script({ attempt: duration, result: saved(21, 'DURATION') }, { result: { status: 'failed', reason: 'unauthorized', error: 'Unauthorized.' } });
    const result = await apply();
    expect(result.error).toBeDefined();
    expect(rollback).toHaveBeenCalledTimes(1);
  });

  it('takes the row back when a save throws mid-row, even for the field that threw', async () => {
    script({ attempt: duration, result: saved(21, 'DURATION') }, { attempt: landed('DESCRIPTION', 'richText', '', false), throws: new Error('socket hang up') });
    const result = await apply();
    expect(result.error).toMatch(/Could not finish this copy/);
    expect(result.failures).toEqual(['Sermon · Detail: The copy was interrupted. This row was put back to how it was.']);
    expect(rollback.mock.calls.map(([, write]) => write.key)).toEqual(['DESCRIPTION', 'DURATION']);
    expect(release).toHaveBeenCalled();
  });

  it('takes the row back when the copy lease is lost between fields', async () => {
    script({ attempt: duration, result: saved(21, 'DURATION') });
    release.renew.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const result = await apply();
    expect(result.error).toMatch(/Could not finish this copy/);
    expect(save).toHaveBeenCalledTimes(1);
    expect(rollback).toHaveBeenCalledTimes(1);
    expect(result.failures[0]).toMatch(/^Sermon · Detail: The copy was interrupted\. This row was put back/);
    release.renew.mockResolvedValue(true);
  });

  it('puts back the last field when the copy lease expires during its save', async () => {
    fixtures(twoRowTarget, targetName, twoRowSource, columns);
    const single = { ...selection, itemIds: [14] };
    const preview = await previewCopyRows(single);
    if (!preview.success) throw new Error(preview.error);
    script({ attempt: landed('DURATION', 'duration', '5'), result: saved(22, 'DURATION') });
    release.renew.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    try {
      const result = await applyCopyRows({ ...single, fingerprint: preview.preview.fingerprint, replaceFields: ['14:DURATION'] });
      expect(result.updated).toBe(0);
      expect(result.error).toMatch(/Could not finish this copy/);
      expect(result.failures).toEqual(['Announcements · Duration: The copy was interrupted. This row was put back to how it was.']);
      expect(rollback).toHaveBeenCalledWith({ channelId: 2, actor }, expect.objectContaining({ itemId: 22, key: 'DURATION' }));
    } finally {
      release.renew.mockResolvedValue(true);
    }
  });

  it('keeps the original Rock failure when the copy lease also expires during the save', async () => {
    fixtures(twoRowTarget, targetName, twoRowSource, columns);
    const single = { ...selection, itemIds: [14] };
    const preview = await previewCopyRows(single);
    if (!preview.success) throw new Error(preview.error);
    script({ attempt: landed('DURATION', 'duration', '5', false), rockError: 'Failed to save changes to Rock.', result: conflict(22, 'DURATION') });
    release.renew.mockResolvedValueOnce(true).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    try {
      const result = await applyCopyRows({ ...single, fingerprint: preview.preview.fingerprint, replaceFields: ['14:DURATION'] });
      expect(result.error).toBeDefined();
      expect(result.failures).toEqual(['Announcements · Duration: Failed to save changes to Rock. This row was put back to how it was.']);
      expect(rollback).toHaveBeenCalledTimes(1);
    } finally {
      release.renew.mockResolvedValue(true);
    }
  });

  it('names the fields that still hold, or may still hold, copied values when a rollback fails, keeping the original failure', async () => {
    script(
      { attempt: duration, result: saved(21, 'DURATION') },
      { attempt: landed('DESCRIPTION', 'richText', ''), result: saved(21, 'DESCRIPTION') },
      { result: conflict(21, 'NOTES') },
      { result: { status: 'failed', reason: 'invalid', error: 'This field cannot be edited.' } },
    );
    rollback.mockImplementation(async (_ctx, write) => (write.key === 'DESCRIPTION' ? 'still-held' : 'unknown'));
    const result = await apply();
    expect(result.updated).toBe(0);
    expect(result.failures[0]).toBe('Sermon · Notes: Changed during copy; left untouched. This row could not be fully put back. Still holds copied values: Detail. May still hold copied values: Duration.');
    expect(result.failures[0]).not.toMatch(/DURATION|DESCRIPTION|[0-9a-f]{8}-[0-9a-f]{4}/);
    expect(result.failures).toHaveLength(2);
  });

  it('reports a rollback that throws as unconfirmed instead of hiding the original failure', async () => {
    script({ attempt: duration, result: saved(21, 'DURATION') }, { result: conflict(21, 'DESCRIPTION') }, { result: conflict(22, 'DURATION') });
    rollback.mockRejectedValue(new Error('boom'));
    const result = await apply();
    expect(result.failures[0]).toBe('Sermon · Detail: Changed during copy; left untouched. This row could not be fully put back. May still hold copied values: Duration.');
  });

  it('leaves a newer edit by someone else in place and says so', async () => {
    script({ attempt: duration, result: saved(21, 'DURATION') }, { result: conflict(21, 'DESCRIPTION') }, { result: conflict(22, 'DURATION') });
    rollback.mockResolvedValue('changed');
    const result = await apply();
    expect(result.failures[0]).toBe('Sermon · Detail: Changed during copy; left untouched. Left as someone else changed it: Duration.');
  });

  it('never takes back a field that saved without changing, or a conflict that never wrote', async () => {
    script(
      { attempt: duration, result: saved(21, 'DURATION', { recorded: false, reason: 'unchanged' }) },
      { result: conflict(21, 'DESCRIPTION') },
      { result: conflict(22, 'DURATION') },
    );
    const result = await apply();
    expect(rollback).not.toHaveBeenCalled();
    expect(result.failures[0]).toBe('Sermon · Detail: Changed during copy; left untouched.');
  });

  it('checks an errored save that may have landed and says it may still hold the copied value when that cannot be confirmed', async () => {
    script({ attempt: landed('DURATION', 'duration', '42', false), result: { status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' } });
    rollback.mockResolvedValue('unknown');
    const result = await apply();
    expect(result.error).toMatch(/Could not finish this copy/);
    expect(result.failures).toEqual(['Sermon · Duration: Failed to save changes to Rock. This row could not be fully put back. May still hold copied values: Duration.']);
    expect(rollback).toHaveBeenCalledWith({ channelId: 2, actor }, expect.objectContaining({ key: 'DURATION', written: '45', before: { value: '42' }, confirmed: false }));
  });

  it('says nothing about a put-back when an errored save turns out never to have landed', async () => {
    script({ attempt: landed('DURATION', 'duration', '42', false), result: { status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' } });
    rollback.mockResolvedValue('unchanged');
    const result = await apply();
    expect(result.failures).toEqual(['Sermon · Duration: Failed to save changes to Rock.']);
  });

  it('keeps a Rock write error that the read-back turned into a conflict: stops the copy after the rollback', async () => {
    script(
      { attempt: duration, result: saved(21, 'DURATION') },
      { attempt: landed('DESCRIPTION', 'richText', '', false), rockError: 'Failed to save changes to Rock.', result: conflict(21, 'DESCRIPTION') },
    );
    const result = await apply();
    expect(result.error).toMatch(/Could not finish this copy/);
    expect(result.failures).toEqual(['Sermon · Detail: Failed to save changes to Rock. This row was put back to how it was.']);
    expect(save).toHaveBeenCalledTimes(2);
    expect(rollback).toHaveBeenCalledTimes(2);
  });

  it('never counts a field as saved when Rock errored on the write, even if its read-back reports saved: puts the row back and stops', async () => {
    script(
      { attempt: duration, result: saved(21, 'DURATION') },
      { attempt: landed('DESCRIPTION', 'richText', '', false), rockError: 'Failed to save changes to Rock.', result: saved(21, 'DESCRIPTION') },
    );
    const result = await apply();
    expect(result).toMatchObject({ updated: 0, error: expect.stringMatching(/Could not finish this copy/) });
    expect(result.failures).toEqual(['Sermon · Detail: Failed to save changes to Rock. This row was put back to how it was.']);
    expect(save).toHaveBeenCalledTimes(2);
    expect(rollback.mock.calls.map(([, write]) => write.key)).toEqual(['DESCRIPTION', 'DURATION']);
  });

  it('checks a field whose write was sent and then lost its lease, and names it when that cannot be confirmed', async () => {
    script({ attempt: landed('DURATION', 'duration', '42', false), throws: new Error('Copy lease expired.') });
    rollback.mockResolvedValue('unknown');
    const result = await apply();
    expect(result.error).toMatch(/Could not finish this copy/);
    expect(result.failures).toEqual(['Sermon · Duration: The copy was interrupted. This row could not be fully put back. May still hold copied values: Duration.']);
  });

  it('does not call a row put back when the only field it took back was left as someone else changed it', async () => {
    script({ attempt: duration, result: saved(21, 'DURATION') }, { result: conflict(21, 'DESCRIPTION') }, { result: conflict(22, 'DURATION') });
    rollback.mockResolvedValue('changed');
    const result = await apply();
    expect(result.failures[0]).toBe('Sermon · Detail: Changed during copy; left untouched. Left as someone else changed it: Duration.');
    expect(result.failures[0]).not.toMatch(/put back/);
  });

  it('says the other fields were put back when only some were left as someone else changed them', async () => {
    script(
      { attempt: duration, result: saved(21, 'DURATION') },
      { attempt: landed('DESCRIPTION', 'richText', ''), result: saved(21, 'DESCRIPTION') },
      { result: conflict(21, 'NOTES') },
      { result: conflict(22, 'DURATION') },
    );
    rollback.mockImplementation(async (_ctx, write) => (write.key === 'DESCRIPTION' ? 'changed' : 'restored'));
    const result = await apply();
    expect(result.failures[0]).toBe('Sermon · Notes: Changed during copy; left untouched. The other copied fields were put back to how they were. Left as someone else changed it: Detail.');
  });

  it('counts a row as updated only when every selected field saved', async () => {
    script(
      { attempt: duration, result: saved(21, 'DURATION') },
      { attempt: landed('DESCRIPTION', 'richText', ''), result: saved(21, 'DESCRIPTION') },
      { attempt: landed('NOTES', 'richText', ''), result: saved(21, 'NOTES') },
      { attempt: landed('DURATION', 'duration', '5'), result: saved(22, 'DURATION') },
    );
    expect(await apply()).toEqual({ added: 0, updated: 2, failures: [] });
    expect(rollback).not.toHaveBeenCalled();
  });
});

describe('applyCopyRows by a caller who may not write', () => {
  const REFUSAL = 'Rock writes are not available on this path.';
  const reader = { personId: 42, personIds: [42] } as never;

  it('is refused before the copy lock, any read of the services or any save', async () => {
    const result = await runAsCaller(reader, () => applyCopyRows({ ...input, fingerprint: 'a'.repeat(64), replaceFields: [] }));
    expect(result).toEqual({ added: 0, updated: 0, failures: [], error: REFUSAL });
    expect(load).not.toHaveBeenCalled();
    expect(acquireFieldLock).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('is refused for a copy with no row to update, rather than answered as copied', async () => {
    fixtures([row(21, 'Sermon', 0, 45)]);
    const copy = { ...input, itemIds: [12] };
    const previewed = await previewCopyRows(copy);
    if (!previewed.success) throw new Error(previewed.error);
    const result = await runAsCaller(reader, () => applyCopyRows({ ...copy, fingerprint: previewed.preview.fingerprint, replaceFields: [] }));
    expect(result).toEqual({ added: 0, updated: 0, failures: [], error: REFUSAL });
    expect(acquireFieldLock).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});
