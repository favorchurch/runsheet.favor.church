jest.mock('@/server-actions/v3/internal/channelAccess', () => ({ requireV3ChannelEditAccess: jest.fn(), PG_INT4_MAX: 2_147_483_647 }));
jest.mock('@/server-actions/v3/internal/sharedPlanSource', () => ({ loadSharedPlanDetails: jest.fn() }));
jest.mock('@/server-actions/v3/plan/operations', () => ({ appendCopiedActivity: jest.fn(), runSaveField: jest.fn() }));
jest.mock('@/lib/v3/fieldLock', () => ({ acquireFieldLock: jest.fn() }));

import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { loadSharedPlanDetails } from '@/server-actions/v3/internal/sharedPlanSource';
import { appendCopiedActivity, runSaveField } from '@/server-actions/v3/plan/operations';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { applyCopyRows, previewCopyRows } from '../server/copyRows';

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
const release = Object.assign(jest.fn().mockResolvedValue(undefined), { renew: jest.fn().mockResolvedValue(true) });

function fixtures(targetItems = target, name = targetName) {
  load.mockImplementation(async (channelId) => ({
    loadedAt: '2026-12-13T01:00:00Z',
    details: {
      channelId,
      contentChannelTypeId: 13,
      name: channelId === 1 ? sourceName : name,
      columns: [{ id: 1, key: 'DESCRIPTION', name: 'Detail' }],
      items: channelId === 1 ? source : targetItems,
    },
  }));
}

beforeEach(() => {
  jest.clearAllMocks();
  editGate.mockImplementation(async (id) => ({ allowed: true, session: {} as never, actor, channelName: id === 1 ? sourceName : targetName, canEdit: true }));
  jest.mocked(acquireFieldLock).mockResolvedValue(release);
  add.mockResolvedValue({ status: 'saved', itemId: 31, history: { recorded: true } });
  save.mockResolvedValue({ status: 'saved', itemId: 21, field: 'DURATION', value: '45', history: { recorded: true } });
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
  expect(save).toHaveBeenCalledWith({ channelId: 2, actor }, { itemId: 21, field: 'DURATION', baseValue: '42', value: '45' }, expect.objectContaining({ title: 'sermon' }));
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
