import type { SaveFieldResult } from '@/lib/v3/plan/types';
import { createFieldSync, fieldKey, fieldMark, rowMarks, summarize, type FieldSaveRequest } from '../fieldSync';
import { validateLocalField } from '../values';

const HISTORY = { recorded: false, reason: 'unconfigured' as const };
const saved = (r: FieldSaveRequest): SaveFieldResult => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY });

/** A save transport whose replies the test releases one by one. */
function controlledSave() {
  const calls: Array<{ request: FieldSaveRequest; resolve: (r: SaveFieldResult) => void; reject: (e: unknown) => void }> = [];
  const save = jest.fn(
    (request: FieldSaveRequest) =>
      new Promise<SaveFieldResult>((resolve, reject) => {
        calls.push({ request, resolve, reject });
      }),
  );
  return { save, calls };
}

const flushPromises = () => new Promise((r) => jest.requireActual<typeof import('timers')>('timers').setImmediate(r));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function setup(online = true) {
  const t = controlledSave();
  let clock = 1_000;
  const sync = createFieldSync({ save: t.save, debounceMs: 500, online, validate: validateLocalField, now: () => clock });
  return { ...t, sync, tick: (ms: number) => (clock += ms) };
}

const KEY = fieldKey(11, 'DURATION');

describe('createFieldSync', () => {
  it('sends a resend of a save that got no answer while offline once the connection is back', async () => {
    const { sync, save, calls } = setup();
    sync.edit(11, 'DURATION', '47', '45');
    jest.advanceTimersByTime(500);
    sync.setOnline(false);
    calls[0].reject(new Error('network'));
    await flushPromises();
    expect(sync.getSnapshot().entries.get(KEY)).toMatchObject({ state: 'local', unreachable: true });

    sync.resend!(KEY, '45', '47');
    expect(sync.getSnapshot().entries.get(KEY)).toMatchObject({ state: 'local', value: '45' });
    sync.setOnline(true);
    jest.advanceTimersByTime(500);
    expect(save).toHaveBeenLastCalledWith({ itemId: 11, field: 'DURATION', baseValue: '47', value: '45' });
  });

  it('sends a restored edit against the base it was typed from, while loaded stays the current plan value', async () => {
    const { sync, save } = setup();
    sync.edit(11, 'ACTIVITYTITLE', 'Mine', 'Theirs now', 'Before');
    const entry = sync.getSnapshot().entries.get(fieldKey(11, 'ACTIVITYTITLE'))!;
    expect(entry.base).toBe('Before');
    expect(entry.loaded).toBe('Theirs now');
    jest.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ baseValue: 'Before', value: 'Mine' }));
  });

  it('sends after the pause with the loaded value as base, and reads Saved only once the server confirms', async () => {
    const { sync, save, calls } = setup();
    sync.edit(11, 'DURATION', '46', '45');
    sync.edit(11, 'DURATION', '47', '45');
    expect(summarize(sync.getSnapshot())).toEqual({ kind: 'saving' });
    expect(fieldMark(sync.getSnapshot().entries.get(KEY))).toBe('saving');
    expect(save).not.toHaveBeenCalled();

    jest.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ itemId: 11, field: 'DURATION', baseValue: '45', value: '47' });
    expect(sync.getSnapshot().entries.get(KEY)?.state).toBe('saving');
    expect(summarize(sync.getSnapshot()).kind).toBe('saving');

    calls[0].resolve(saved(calls[0].request));
    await flushPromises();
    expect(sync.getSnapshot().entries.get(KEY)?.state).toBe('saved');
    expect(summarize(sync.getSnapshot())).toEqual({ kind: 'saved', at: 1_000 });
  });

  it('sends a value typed while a save is in flight after it, on the confirmed base, and is not Saved in between', async () => {
    const { sync, save, calls } = setup();
    sync.edit(11, 'DURATION', '46', '45');
    jest.advanceTimersByTime(500);
    sync.edit(11, 'DURATION', '48', '45');
    jest.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledTimes(1);

    calls[0].resolve(saved(calls[0].request));
    await flushPromises();
    // The server holds 46, the screen shows 48: not saved.
    expect(summarize(sync.getSnapshot()).kind).toBe('saving');
    jest.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledTimes(2);
    expect(calls[1].request).toEqual({ itemId: 11, field: 'DURATION', baseValue: '46', value: '48' });
    calls[1].resolve(saved(calls[1].request));
    await flushPromises();
    expect(summarize(sync.getSnapshot()).kind).toBe('saved');
  });

  it('keeps a refused value as Not saved and sends it again on Retry', async () => {
    const { sync, save, calls } = setup();
    sync.edit(3, 'DESCRIPTION', '<p>Ushers at doors.</p>', '<p>Final checks.</p>');
    jest.advanceTimersByTime(500);
    calls[0].resolve({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    await flushPromises();
    const entry = sync.getSnapshot().entries.get(fieldKey(3, 'DESCRIPTION'));
    expect(entry?.state).toBe('failed');
    expect(entry?.value).toBe('<p>Ushers at doors.</p>');
    expect(fieldMark(entry)).toBe('notSaved');
    expect(summarize(sync.getSnapshot())).toEqual({ kind: 'failed', count: 1, retryable: 1 });

    sync.retry();
    expect(save).toHaveBeenCalledTimes(2);
    expect(calls[1].request.baseValue).toBe('<p>Final checks.</p>');
    calls[1].resolve(saved(calls[1].request));
    await flushPromises();
    expect(summarize(sync.getSnapshot()).kind).toBe('saved');
  });

  it('treats a save that never reached the server as Not saved', async () => {
    const { sync, calls } = setup();
    sync.edit(3, 'AUDIO', 'Handheld 2', '');
    jest.advanceTimersByTime(500);
    calls[0].reject(new Error('network'));
    await flushPromises();
    expect(sync.getSnapshot().entries.get(fieldKey(3, 'AUDIO'))?.state).toBe('failed');
  });

  it('waits on a conflict; Keep mine replaces their value knowingly, Use theirs sends nothing', async () => {
    const { sync, save, calls } = setup();
    const by = { personId: 2, displayName: 'Paolo Reyes', changedAt: '' };
    sync.edit(11, 'DESCRIPTION', 'mine', 'loaded');
    jest.advanceTimersByTime(500);
    calls[0].resolve({ status: 'conflict', itemId: 11, field: 'DESCRIPTION', theirs: 'theirs', by });
    await flushPromises();
    const key = fieldKey(11, 'DESCRIPTION');
    expect(sync.getSnapshot().entries.get(key)).toMatchObject({ state: 'conflict', value: 'mine', theirs: 'theirs', by });
    expect(summarize(sync.getSnapshot())).toEqual({ kind: 'conflict', count: 1 });

    // Typing on keeps the decision open and sends nothing.
    sync.edit(11, 'DESCRIPTION', 'mine, more', 'loaded');
    jest.advanceTimersByTime(2000);
    expect(save).toHaveBeenCalledTimes(1);

    sync.keepMine(key);
    expect(save).toHaveBeenCalledTimes(2);
    expect(calls[1].request).toEqual({ itemId: 11, field: 'DESCRIPTION', baseValue: 'theirs', value: 'mine, more' });

    calls[1].resolve({ status: 'conflict', itemId: 11, field: 'DESCRIPTION', theirs: 'newer', by });
    await flushPromises();
    sync.useTheirs(key);
    expect(sync.getSnapshot().entries.get(key)).toMatchObject({ state: 'saved', value: 'newer', base: 'newer' });
    jest.advanceTimersByTime(2000);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('holds edits on this device while offline and sends them on reconnect', async () => {
    const { sync, save, calls } = setup(false);
    sync.edit(11, 'DURATION', '47', '45');
    jest.advanceTimersByTime(2000);
    expect(save).not.toHaveBeenCalled();
    expect(fieldMark(sync.getSnapshot().entries.get(KEY))).toBe('local');
    expect(summarize(sync.getSnapshot())).toEqual({ kind: 'offline', waiting: 1 });

    sync.setOnline(true);
    expect(save).toHaveBeenCalledTimes(1);
    calls[0].resolve(saved(calls[0].request));
    await flushPromises();
    expect(summarize(sync.getSnapshot()).kind).toBe('saved');
  });

  it('does not send an empty title or a bad duration, and counts them as not saved', () => {
    const { sync, save } = setup();
    sync.edit(11, 'ACTIVITYTITLE', '  ', 'Sermon');
    sync.edit(11, 'DURATION', '2000', '45');
    jest.advanceTimersByTime(2000);
    expect(save).not.toHaveBeenCalled();
    expect(sync.getSnapshot().entries.get(fieldKey(11, 'ACTIVITYTITLE'))?.state).toBe('invalid');
    expect(summarize(sync.getSnapshot())).toEqual({ kind: 'failed', count: 2, retryable: 0 });
  });

  it('an invalid value cancels the queued save and remembers the last valid one until it is valid again', () => {
    const { sync, save } = setup();
    sync.edit(11, 'DURATION', '47', '45');
    sync.edit(11, 'DURATION', '', '45');
    sync.edit(11, 'DURATION', 'ab', '45');
    jest.advanceTimersByTime(2000);
    expect(save).not.toHaveBeenCalled();
    expect(sync.getSnapshot().entries.get(KEY)).toMatchObject({ state: 'invalid', value: 'ab', lastValid: '47' });

    sync.edit(11, 'DURATION', '48', '45');
    expect(sync.getSnapshot().entries.get(KEY)?.lastValid).toBeUndefined();
    jest.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledWith({ itemId: 11, field: 'DURATION', baseValue: '45', value: '48' });
  });

  it('a save confirmed after the field went invalid does not read Saved', async () => {
    const { sync, save, calls } = setup();
    sync.edit(11, 'DURATION', '47', '45');
    jest.advanceTimersByTime(500);
    sync.edit(11, 'DURATION', '', '45');
    calls[0].resolve(saved(calls[0].request));
    await flushPromises();
    expect(sync.getSnapshot().entries.get(KEY)).toMatchObject({ state: 'invalid', base: '47', lastValid: '47' });
    expect(summarize(sync.getSnapshot())).toEqual({ kind: 'failed', count: 1, retryable: 0 });

    // Back to the confirmed value: nothing more to send.
    sync.edit(11, 'DURATION', '47', '45');
    jest.advanceTimersByTime(2000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(summarize(sync.getSnapshot()).kind).toBe('saved');
  });

  it('a save that fails or cannot reach the server after the field went invalid leaves it invalid, with nothing to Retry', async () => {
    const { sync, save, calls } = setup();
    sync.edit(11, 'DURATION', '47', '45');
    sync.edit(12, 'DURATION', '30', '25');
    jest.advanceTimersByTime(500);
    sync.edit(11, 'DURATION', '', '45');
    sync.edit(12, 'DURATION', 'x', '25');
    calls[0].reject(new Error('network'));
    calls[1].resolve({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    await flushPromises();
    expect(sync.getSnapshot().entries.get(KEY)).toMatchObject({ state: 'invalid', value: '', lastValid: '47' });
    expect(sync.getSnapshot().entries.get(fieldKey(12, 'DURATION'))).toMatchObject({ state: 'invalid', value: 'x', lastValid: '30' });
    expect(summarize(sync.getSnapshot())).toEqual({ kind: 'failed', count: 2, retryable: 0 });

    sync.retry();
    sync.setOnline(false);
    sync.setOnline(true);
    jest.advanceTimersByTime(2000);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('a reply that lands offline after the field went invalid is not sent on reconnect', async () => {
    const { sync, save, calls } = setup();
    sync.edit(11, 'DURATION', '47', '45');
    jest.advanceTimersByTime(500);
    sync.edit(11, 'DURATION', 'ab', '45');
    sync.setOnline(false);
    calls[0].reject(new Error('offline'));
    await flushPromises();
    expect(sync.getSnapshot().entries.get(KEY)?.state).toBe('invalid');
    sync.setOnline(true);
    jest.advanceTimersByTime(2000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('typing back to the confirmed value needs no save; nothing is recorded for an untouched field', () => {
    const { sync, save } = setup();
    sync.edit(11, 'DURATION', '45', '45');
    expect(sync.getSnapshot().entries.size).toBe(0);
    sync.edit(11, 'DURATION', '46', '45');
    sync.edit(11, 'DURATION', '45', '45');
    jest.advanceTimersByTime(2000);
    expect(save).not.toHaveBeenCalled();
    expect(summarize(sync.getSnapshot()).kind).toBe('saved');
  });

  it('forgets fields of deleted activities, and ignores their late replies', async () => {
    const { sync, calls } = setup();
    sync.edit(11, 'DURATION', '47', '45');
    sync.edit(12, 'DURATION', '20', '15');
    jest.advanceTimersByTime(500);
    sync.retain(new Set([12]));
    expect([...sync.getSnapshot().entries.keys()]).toEqual([fieldKey(12, 'DURATION')]);
    calls[0].resolve({ status: 'failed', reason: 'not-found', error: 'gone' });
    await flushPromises();
    expect(sync.getSnapshot().entries.has(KEY)).toBe(false);
  });

  it('marks each row by its worst field', () => {
    const { sync } = setup();
    sync.edit(1, 'DURATION', '5', '4');
    sync.edit(2, 'ACTIVITYTITLE', '', 'x');
    sync.edit(2, 'DURATION', '9', '8');
    expect(rowMarks(sync.getSnapshot())).toEqual({ 1: 'saving', 2: 'notSaved' });
  });

  it('starts again from the reloaded value when the plan has moved past a confirmed save', async () => {
    const { sync, save, calls } = setup();
    const key = fieldKey(11, 'LIGHTING');
    sync.edit(11, 'LIGHTING', 'A', 'X');
    jest.advanceTimersByTime(500);
    calls[0].resolve(saved(calls[0].request));
    await flushPromises();

    // The plan reloads with someone else's value; typing my old value again must be sent on their base.
    sync.edit(11, 'LIGHTING', 'A', 'B');
    expect(sync.getSnapshot().entries.get(key)).toMatchObject({ state: 'pending', base: 'B', loaded: 'B' });
    jest.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledTimes(2);
    expect(calls[1].request).toEqual({ itemId: 11, field: 'LIGHTING', baseValue: 'B', value: 'A' });
    calls[1].resolve(saved(calls[1].request));
    await flushPromises();

    // The plan reloads with my own value; the next edit starts from it and stays shown once saved.
    sync.edit(11, 'LIGHTING', 'A2', 'A');
    expect(sync.getSnapshot().entries.get(key)).toMatchObject({ base: 'A', loaded: 'A' });
    // Back to the reloaded value with nothing to send: the entry goes away.
    sync.edit(11, 'LIGHTING', 'A', 'A');
    jest.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('settle forgets only confirmed fields with nothing waiting or in flight', async () => {
    const { sync, calls } = setup();
    sync.edit(11, 'LIGHTING', 'A', 'X');
    jest.advanceTimersByTime(500);
    calls[0].resolve(saved(calls[0].request));
    await flushPromises();
    sync.edit(11, 'AUDIO', 'B', 'Y');
    sync.settle(() => true);
    expect(sync.getSnapshot().entries.has(fieldKey(11, 'LIGHTING'))).toBe(false);
    expect(sync.getSnapshot().entries.get(fieldKey(11, 'AUDIO'))).toMatchObject({ state: 'pending', value: 'B' });
    jest.advanceTimersByTime(500);
    sync.settle(() => true);
    expect(sync.getSnapshot().entries.get(fieldKey(11, 'AUDIO'))).toMatchObject({ value: 'B' });
  });

  it('keeps the newer value when the in-flight save is refused or conflicts', async () => {
    const { sync, save, calls } = setup();
    sync.edit(11, 'DURATION', '46', '45');
    jest.advanceTimersByTime(500);
    sync.edit(11, 'DURATION', '48', '45');
    calls[0].resolve({ status: 'failed', reason: 'rock-error', error: 'nope' });
    await flushPromises();
    expect(sync.getSnapshot().entries.get(KEY)).toMatchObject({ state: 'failed', value: '48', base: '45' });
    sync.retry(KEY);
    expect(calls[1].request).toEqual({ itemId: 11, field: 'DURATION', baseValue: '45', value: '48' });

    sync.edit(11, 'DURATION', '50', '45');
    calls[1].resolve({ status: 'conflict', itemId: 11, field: 'DURATION', theirs: '30', by: null });
    await flushPromises();
    expect(sync.getSnapshot().entries.get(KEY)).toMatchObject({ state: 'conflict', value: '50', theirs: '30' });
    jest.advanceTimersByTime(2000);
    expect(save).toHaveBeenCalledTimes(2);
    sync.keepMine(KEY);
    expect(calls[2].request).toEqual({ itemId: 11, field: 'DURATION', baseValue: '30', value: '50' });
  });

  it('ignores a stale reply for a field that has a newer request in flight', async () => {
    const { sync, calls } = setup();
    sync.edit(11, 'DURATION', '46', '45');
    jest.advanceTimersByTime(500);
    sync.retain(new Set());
    sync.edit(11, 'DURATION', '50', '40');
    jest.advanceTimersByTime(500);
    expect(calls).toHaveLength(2);
    calls[0].resolve(saved(calls[0].request));
    await flushPromises();
    expect(sync.getSnapshot().entries.get(KEY)).toMatchObject({ state: 'saving', value: '50', base: '40' });
    expect(sync.getSnapshot().lastSavedAt).toBeNull();
  });

  it('sends again on reconnect a save that failed because the network was gone, but not a refused one', async () => {
    const { sync, save, calls } = setup();
    sync.edit(11, 'DURATION', '47', '45');
    sync.edit(12, 'DURATION', '20', '15');
    jest.advanceTimersByTime(500);
    calls[0].reject(new Error('network'));
    calls[1].resolve({ status: 'failed', reason: 'rock-error', error: 'refused' });
    await flushPromises();
    sync.setOnline(false);
    sync.setOnline(true);
    expect(save).toHaveBeenCalledTimes(3);
    expect(calls[2].request.itemId).toBe(11);
    expect(sync.getSnapshot().entries.get(fieldKey(12, 'DURATION'))?.state).toBe('failed');
  });

  it('offers Retry only for values it can send', async () => {
    const { sync, calls } = setup();
    sync.edit(11, 'ACTIVITYTITLE', '', 'Sermon');
    expect(summarize(sync.getSnapshot())).toEqual({ kind: 'failed', count: 1, retryable: 0 });
    sync.edit(12, 'DURATION', '20', '15');
    jest.advanceTimersByTime(500);
    calls[0].resolve({ status: 'failed', reason: 'rock-error', error: 'refused' });
    await flushPromises();
    expect(summarize(sync.getSnapshot())).toEqual({ kind: 'failed', count: 2, retryable: 1 });
  });

  it('sends a field still in its typing pause when disposed (leaving the page), once, and nothing after', async () => {
    const { sync, save } = setup();
    sync.edit(11, 'DURATION', '46', '45');
    sync.dispose();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toMatchObject({ itemId: 11, field: 'DURATION', baseValue: '45', value: '46' });
    jest.advanceTimersByTime(600);
    sync.resume();
    jest.advanceTimersByTime(600);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('sends a field again after resume when its answer arrived while disposed', async () => {
    const { sync, save, calls } = setup();
    sync.edit(11, 'DURATION', '46', '45');
    sync.dispose();
    calls[0].resolve(saved(calls[0].request));
    await flushPromises();
    sync.resume();
    jest.advanceTimersByTime(600);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toMatchObject({ itemId: 11, field: 'DURATION', value: '46' });
  });
});
