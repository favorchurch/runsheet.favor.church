import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import {
  editorSession,
  fakeRock,
  MNL_CHANNEL,
  seedRunsheets,
  unconfigureStore,
  viewerSession,
} from './__fixtures__/fakeRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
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

  it('rejects a malformed batch', async () => {
    const result = await applyOfflineBatch({ channelId: MNL_CHANNEL, ops: [] });
    expect(result).toEqual({ success: false, error: 'Invalid offline changes.', results: [] });
  });
});
