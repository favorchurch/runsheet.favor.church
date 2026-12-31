import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { runAsCaller } from '@/auth0-hooks/server/callerSession';
import * as fieldLock from '@/lib/v3/fieldLock';
import { fakeDataCache } from './__fixtures__/fakeDataCache';
import {
  configureStore,
  editorSession,
  fakeRock,
  MNL_CHANNEL,
  seedRunsheets,
  unconfigureStore,
  viewerSession,
} from './__fixtures__/fakeRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('./__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
const mockLock = { waitMs: 200 };
jest.mock('@/server-actions/internal/writeLock', () => {
  const actual = jest.requireActual<any>('@/server-actions/internal/writeLock');
  // A call these tests stop halfway keeps its lock, so a create waits a moment here and not the full five seconds.
  return {
    ...actual,
    withWriteLock: (keys: any, work: any, waitMs?: number) => actual.withWriteLock(keys, work, waitMs && Math.min(waitMs, mockLock.waitMs)),
  };
});

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  seedRunsheets();
  unconfigureStore();
  mockSession.mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

import { applyOfflineBatch } from './applyOfflineBatch';

describe('applyOfflineBatch', () => {
  it('applies each op against its own base value and reports per-op results', async () => {
    fakeRock.setValue(3, 'DESCRIPTION', '<p>Changed online</p>');

    const result = await applyOfflineBatch({
      channelId: MNL_CHANNEL,
      ops: [
        { opId: 'a', kind: 'saveField', itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Offline edit</p>' },
        { opId: 'b', kind: 'saveField', itemId: 3, field: 'DESCRIPTION', baseValue: '<p>Series 3</p>', value: '<p>Mine</p>' },
        { opId: 'c', kind: 'add', clientId: 'tmp-1', afterItemId: 1, title: '<p>Offline new</p>' },
        { opId: 'd', kind: 'saveField', itemId: 'tmp-1', field: 'AUDIO', baseValue: '', value: '<p>For the new row</p>' },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.results.map((r) => [r.opId, r.result.status])).toEqual([
      ['a', 'saved'],
      ['b', 'conflict'],
      ['c', 'saved'],
      ['d', 'saved'],
    ]);
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Offline edit</p>');
    expect(fakeRock.value(3, 'DESCRIPTION')).toBe('<p>Changed online</p>');
    const newId = (result.results[2].result as { itemId: number }).itemId;
    expect(fakeRock.value(newId, 'AUDIO')).toBe('<p>For the new row</p>');
  });

  it('fails an op that refers to a row that was never created, and carries on', async () => {
    const result = await applyOfflineBatch({
      channelId: MNL_CHANNEL,
      ops: [
        { opId: 'a', kind: 'delete', itemId: 'tmp-missing' },
        { opId: 'b', kind: 'move', itemId: 3, direction: 'up' },
      ],
    });
    expect(result.results[0].result).toMatchObject({ status: 'failed', reason: 'not-found' });
    expect(result.results[1].result).toMatchObject({ status: 'saved' });
  });

  it('gives a viewer an authorization error for every op and writes nothing', async () => {
    mockSession.mockResolvedValue(viewerSession());
    const result = await applyOfflineBatch({
      channelId: MNL_CHANNEL,
      ops: [
        { opId: 'a', kind: 'saveField', itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>x</p>' },
        { opId: 'b', kind: 'delete', itemId: 2 },
      ],
    });
    expect(result.success).toBe(false);
    expect(result.results.every((r) => r.result.status === 'failed' && (r.result as any).reason === 'unauthorized')).toBe(true);
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('is safe to replay after a lost response: no second row, no second move', async () => {
    const batch = {
      channelId: MNL_CHANNEL,
      ops: [
        { opId: 'op-add', kind: 'add' as const, clientId: 'tmp-1', afterItemId: 1, title: '<p>Prayer</p>' },
        { opId: 'op-dup', kind: 'duplicate' as const, clientId: 'tmp-2', itemId: 3 },
        { opId: 'op-move', kind: 'move' as const, itemId: 3, direction: 'up' as const, baseAfterItemId: 2 },
        { opId: 'op-field', kind: 'saveField' as const, itemId: 'tmp-1', field: 'AUDIO', baseValue: '', value: '<p>Mic 2</p>' },
      ],
    };

    const first = await applyOfflineBatch(batch);
    expect(first.results.map((r) => r.result.status)).toEqual(['saved', 'saved', 'saved', 'saved']);
    const afterFirst = fakeRock.channelItems(MNL_CHANNEL).map((item) => item.Title);
    expect(afterFirst).toEqual(['Welcome', 'Prayer', 'Sermon', 'Worship', 'Sermon']);

    const replay = await applyOfflineBatch(batch);

    expect(fakeRock.channelItems(MNL_CHANNEL).map((item) => item.Title)).toEqual(afterFirst);
    expect(replay.results[0].result).toEqual({
      status: 'saved',
      itemId: (first.results[0].result as { itemId: number }).itemId,
      history: { recorded: false, reason: 'unchanged' },
    });
    expect(replay.results[1].result).toMatchObject({ status: 'saved', itemId: (first.results[1].result as { itemId: number }).itemId });
    expect(replay.results[2].result).toMatchObject({ status: 'failed', reason: 'conflict' });
    expect(replay.results[3].result).toMatchObject({ status: 'saved', history: { recorded: false, reason: 'unchanged' } });
  });

  it('folds chained edits to one field so a replay does not conflict with the user\'s own last edit', async () => {
    const batch = {
      channelId: MNL_CHANNEL,
      ops: [
        { opId: 'e1', kind: 'saveField' as const, itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>b</p>' },
        { opId: 'e2', kind: 'saveField' as const, itemId: 1, field: 'AUDIO', baseValue: '<p>b</p>', value: '<p>c</p>' },
      ],
    };

    const first = await applyOfflineBatch(batch);
    expect(first.success).toBe(true);
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>c</p>');

    const replay = await applyOfflineBatch(batch);
    expect(replay.success).toBe(true);
    expect(replay.results.map((r) => [r.opId, r.result.status])).toEqual([
      ['e1', 'saved'],
      ['e2', 'saved'],
    ]);
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>c</p>');
  });

  it('maps a replayed duplicate to its copy even when its source was deleted later in the batch', async () => {
    const batch = {
      channelId: MNL_CHANNEL,
      ops: [
        { opId: 'd1', kind: 'duplicate' as const, clientId: 'copy', itemId: 3 },
        { opId: 'd2', kind: 'delete' as const, itemId: 3 },
        { opId: 'd3', kind: 'saveField' as const, itemId: 'copy', field: 'AUDIO', baseValue: '', value: '<p>On the copy</p>' },
      ],
    };

    const first = await applyOfflineBatch(batch);
    const copyId = (first.results[0].result as { itemId: number }).itemId;

    const replay = await applyOfflineBatch(batch);

    expect(replay.results[0].result).toMatchObject({ status: 'saved', itemId: copyId });
    expect(replay.results[2].result).toMatchObject({ status: 'saved', itemId: copyId });
    expect(fakeRock.channelItems(MNL_CHANNEL).map((item) => item.Title)).toEqual(['Welcome', 'Worship', 'Sermon']);
  });

  it('rejects duplicate op ids', async () => {
    const result = await applyOfflineBatch({
      channelId: MNL_CHANNEL,
      ops: [
        { opId: 'same', kind: 'delete', itemId: 2 },
        { opId: 'same', kind: 'delete', itemId: 3 },
      ],
    });
    expect(result).toEqual({ success: false, error: 'Invalid offline changes.', results: [] });
  });

  it('skips a move whose base order no longer holds', async () => {
    const result = await applyOfflineBatch({
      channelId: MNL_CHANNEL,
      ops: [{ opId: 'm', kind: 'move', itemId: 3, direction: 'up', baseAfterItemId: 1 }],
    });
    expect(result.results[0].result).toMatchObject({ status: 'failed', reason: 'conflict' });
    expect(fakeRock.channelItems(MNL_CHANNEL).map((item) => item.Id)).toEqual([1, 2, 3]);
  });

  it('rejects a malformed batch', async () => {
    const result = await applyOfflineBatch({ channelId: MNL_CHANNEL, ops: [] });
    expect(result).toEqual({ success: false, error: 'Invalid offline changes.', results: [] });
  });
});

describe('an offline add or duplicate that only half finished, sent again', () => {
  const { post, patch, del } = fakeRock;
  afterEach(() => {
    Object.assign(fakeRock, { post, patch, del });
  });

  const down = () => {
    throw new Error('Rock API error: 500');
  };
  const isDoneMark = (url: string, body: any) => url.startsWith('/ContentChannelItems/') && typeof body.ForeignKey === 'string';
  const rowCount = () => fakeRock.channelItems(MNL_CHANNEL).length;
  /** Everything a person would miss on the activity, and its place (the row above). */
  const activity = (itemId: number) => {
    const rows = fakeRock.channelItems(MNL_CHANNEL);
    return {
      after: rows[rows.findIndex((row) => row.Id === itemId) - 1]?.Id ?? null,
      title: fakeRock.items.get(itemId)!.Title,
      values: Object.fromEntries(
        ['ACTIVITYTITLE', 'DURATION', 'SONGITEMID', 'PLATFORM', 'DESCRIPTION', 'AUDIO', 'SIBLINGKEY'].map((key) => [key, fakeRock.value(itemId, key)]),
      ),
    };
  };
  const none = { SONGITEMID: undefined, PLATFORM: undefined, DESCRIPTION: undefined, SIBLINGKEY: undefined };

  const cases = [
    {
      kind: 'add',
      op: { opId: 'op-add', kind: 'add' as const, clientId: 'tmp', afterItemId: 1, title: '<p>Prayer</p>', durationMinutes: 7 },
      title: 'Prayer',
      expected: { after: 1, title: 'Prayer', values: { ...none, ACTIVITYTITLE: '<p>Prayer</p>', DURATION: '7' } },
      summary: 'Added activity "Prayer"',
    },
    {
      kind: 'duplicate',
      op: { opId: 'op-dup', kind: 'duplicate' as const, clientId: 'tmp', itemId: 2 },
      title: 'Worship',
      expected: {
        after: 2,
        title: 'Worship',
        values: {
          ACTIVITYTITLE: '<p>Worship</p>',
          DURATION: '20',
          SONGITEMID: '555',
          PLATFORM: 'Jo Leader',
          DESCRIPTION: '<p>Two songs</p>',
          SIBLINGKEY: undefined,
        },
      },
      summary: 'Duplicated activity "Worship"',
    },
  ];

  beforeEach(() => {
    fakeRock.setValue(2, 'DESCRIPTION', '<p>Two songs</p>');
    fakeRock.setValue(2, 'SIBLINGKEY', 'sib-2');
  });

  /** The queued op, then an edit that names the new activity by its client id. */
  const batchOf = (op: (typeof cases)[number]['op']) => ({
    channelId: MNL_CHANNEL,
    ops: [op, { opId: 'op-field', kind: 'saveField' as const, itemId: 'tmp', field: 'AUDIO', baseValue: '', value: '<p>After</p>' }],
  });

  /** Sends the batch, and never gets an answer once Rock has created the item. */
  async function stopAfterCreate(batch: ReturnType<typeof batchOf>) {
    let stop = () => {};
    const stopped = new Promise<void>((resolve) => {
      stop = resolve;
    });
    fakeRock.post = async (url, body) => {
      const result = await post(url, body);
      if (url !== '/ContentChannelItems') return result;
      stop();
      return new Promise(() => {});
    };
    void applyOfflineBatch(batch);
    await stopped;
    fakeRock.post = post;
  }

  /** The new activities under this title: every row but the three seeded ones. */
  const made = (title: string) => fakeRock.channelItems(MNL_CHANNEL).filter((item) => item.Id > 3 && item.Title === title);

  describe.each(cases)('$kind', ({ op, title, expected, summary }) => {
    const whole = { ...expected, values: { ...expected.values, AUDIO: '<p>After</p>' } };
    const entries = (store: ReturnType<typeof configureStore>) =>
      store.appended.flatMap((body) => body.p_entries).filter((entry) => entry.field_key === 'activity');

    /** One new row holding everything, the follow-on edit on it, one change-log entry, and no writes after that. */
    async function expectOneWholeActivity(store: ReturnType<typeof configureStore>, first: number) {
      const again = await applyOfflineBatch(batchOf(op));

      expect(again.results.map((r) => r.result)).toMatchObject([
        { status: 'saved', itemId: first },
        { status: 'saved', itemId: first },
      ]);
      expect(made(title).map((item) => item.Id)).toEqual([first]);
      expect(rowCount()).toBe(4);
      expect(activity(first)).toEqual(whole);
      expect(fakeRock.items.get(first)).toMatchObject({ ForeignKey: `v3op:${op.opId}` });
      expect(entries(store).map((entry) => entry.summary)).toEqual([summary]);

      const writes = fakeRock.dataWrites().length;
      const third = await applyOfflineBatch(batchOf(op));
      expect(third.results.map((r) => r.result)).toMatchObject([
        { status: 'saved', itemId: first, history: { recorded: false, reason: 'unchanged' } },
        { status: 'saved', itemId: first },
      ]);
      expect(fakeRock.dataWrites()).toHaveLength(writes);
    }

    it('leaves one whole activity when the finished-marker write failed the first time', async () => {
      const store = configureStore();
      fakeRock.patch = async (url, body) => (isDoneMark(url, body) ? down() : patch(url, body));
      await applyOfflineBatch(batchOf(op));
      fakeRock.patch = patch;
      const [first] = made(title);

      await expectOneWholeActivity(store, first.Id);
    });

    it('leaves one whole activity when the first call stopped right after creating the item', async () => {
      const store = configureStore();
      await stopAfterCreate(batchOf(op));
      const [first] = made(title);
      expect(first).toMatchObject({ ForeignKey: `v3pend:${op.opId}` });

      await expectOneWholeActivity(store, first.Id);
    });

    it('keeps what someone else saved on the unfinished activity', async () => {
      await stopAfterCreate(batchOf(op));
      const [first] = made(title);
      fakeRock.setValue(first.Id, 'DURATION', '25');
      fakeRock.items.get(first.Id)!.Title = 'Response';

      const again = await applyOfflineBatch({ channelId: MNL_CHANNEL, ops: [op] });

      expect(again.results[0].result).toMatchObject({ status: 'saved', itemId: first.Id });
      expect(fakeRock.value(first.Id, 'DURATION')).toBe('25');
      expect(fakeRock.items.get(first.Id)!.Title).toBe('Response');
      expect(fakeRock.value(first.Id, 'ACTIVITYTITLE')).toBeUndefined();
    });

    it('takes out the row it made when a field save fails, so the retry makes one whole activity', async () => {
      const store = configureStore();
      fakeRock.post = async (url, body) => (url === '/AttributeValues' && body.AttributeId === 8432 ? down() : post(url, body));

      const first = await applyOfflineBatch(batchOf(op));

      expect(first.results[0].result).toMatchObject({ status: 'failed', reason: 'rock-error' });
      expect(first.results[1].result).toMatchObject({ status: 'failed', reason: 'not-found' });
      expect(made(title)).toEqual([]);
      expect(rowCount()).toBe(3);
      expect(entries(store)).toEqual([]);
      fakeRock.post = post;

      const again = await applyOfflineBatch(batchOf(op));
      expect(again.results.map((r) => r.result.status)).toEqual(['saved', 'saved']);
      const { itemId } = again.results[0].result as { itemId: number };
      expect(made(title).map((item) => item.Id)).toEqual([itemId]);
      expect(rowCount()).toBe(4);
      expect(activity(itemId)).toEqual(whole);
      expect(entries(store).map((entry) => entry.summary)).toEqual([summary]);
    });
  });

  it('makes its own activity, and leaves another request\'s unfinished one alone', async () => {
    await stopAfterCreate(batchOf(cases[0].op));
    const [left] = made('Prayer');
    const unfinished = activity(left.Id);

    const other = await applyOfflineBatch({
      channelId: MNL_CHANNEL,
      ops: [{ opId: 'op-other', kind: 'add', afterItemId: 3, title: '<p>Offering</p>' }],
    });

    const { itemId } = other.results[0].result as { itemId: number };
    expect(itemId).not.toBe(left.Id);
    expect(rowCount()).toBe(5);
    expect(fakeRock.items.get(itemId)).toMatchObject({ Title: 'Offering', ForeignKey: 'v3op:op-other' });
    expect(fakeRock.items.get(left.Id)).toMatchObject({ ForeignKey: 'v3pend:op-add' });
    expect(activity(left.Id)).toEqual(unfinished);
  });

  it('says the source is deleted, not that a row may remain, when no earlier call made a copy', async () => {
    await fakeRock.del('/ContentChannelItems/2');
    fakeRock.writes = [];

    const result = await applyOfflineBatch(batchOf(cases[1].op));

    expect(result.results[0].result).toEqual({ status: 'failed', reason: 'not-found', error: 'This activity was deleted.' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });

  it('makes no second copy, and keeps the unfinished one, when the source of an unfinished duplicate is gone', async () => {
    const batch = batchOf(cases[1].op);
    await stopAfterCreate(batch);
    const [first] = made('Worship');
    await fakeRock.del('/ContentChannelItems/2');
    fakeRock.writes = [];

    const again = await applyOfflineBatch(batch);

    expect(again.results[0].result).toEqual({
      status: 'failed',
      reason: 'not-found',
      error: 'An incomplete row may remain. Reload the destination before retrying.',
    });
    expect(fakeRock.channelItems(MNL_CHANNEL).map((item) => item.Id)).toEqual([1, first.Id, 3]);
    expect(fakeRock.items.get(first.Id)).toMatchObject({ ForeignKey: 'v3pend:op-dup' });
    expect(fakeRock.dataWrites()).toEqual([]);
  });
});

describe('applyOfflineBatch by a caller who may not write', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('answers each change with the refusal, asks for no lock and writes nothing', async () => {
    const lock = jest.spyOn(fieldLock, 'acquireFieldLock');
    const result = await runAsCaller({ ...editorSession('MNL'), personId: 1, personIds: [1] } as never, () =>
      applyOfflineBatch({
        channelId: MNL_CHANNEL,
        ops: [
          { opId: 'a', kind: 'saveField', itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>Offline edit</p>' },
          { opId: 'b', kind: 'add', clientId: 'tmp-1', afterItemId: 1, title: '<p>Offline new</p>' },
          { opId: 'c', kind: 'delete', itemId: 3 },
        ],
      }),
    );
    const refusal = { status: 'failed', reason: 'unauthorized', error: 'Rock writes are not available on this path.' };
    expect(result).toEqual({
      success: false,
      error: 'Rock writes are not available on this path.',
      results: [
        { opId: 'a', result: refusal },
        { opId: 'b', result: refusal },
        { opId: 'c', result: refusal },
      ],
    });
    expect(lock).not.toHaveBeenCalled();
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Mics on</p>');
  });
});
