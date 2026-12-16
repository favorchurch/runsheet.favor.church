import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from './__fixtures__/fakeDataCache';
import {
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
