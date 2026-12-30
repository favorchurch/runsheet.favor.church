import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { runAsCaller } from '@/auth0-hooks/server/callerSession';
import * as fieldLock from '@/lib/v3/fieldLock';
import { fakeDataCache } from './__fixtures__/fakeDataCache';
import { editorSession, fakeRock, MNL_CHANNEL, seedRunsheets, unconfigureStore } from './__fixtures__/fakeRock';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('./__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('./__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

import { saveDraft } from './saveDraft';

const mockSession = jest.mocked(getRockSession);

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  seedRunsheets();
  unconfigureStore();
  mockSession.mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('saveDraft by a caller who may not write', () => {
  it('is refused before any lock is asked for or any item changes', async () => {
    const lock = jest.spyOn(fieldLock, 'acquireFieldLock');
    const draft = {
      channelId: MNL_CHANNEL,
      saveKey: 'draft-1',
      baseOrder: [1, 2, 3],
      fields: [{ itemId: 1, field: 'AUDIO', baseValue: '<p>Mics on</p>', value: '<p>New</p>' }],
      newRows: [],
      groups: [],
      moves: [],
      deletes: [],
    };
    const result = await runAsCaller({ ...editorSession('MNL'), personId: 1, personIds: [1] } as never, () => saveDraft(draft as never));
    expect(result).toEqual({ status: 'failed', reason: 'unauthorized', error: 'Rock writes are not available on this path.' });
    expect(lock).not.toHaveBeenCalled();
    expect(fakeRock.dataWrites()).toEqual([]);
    expect(fakeRock.value(1, 'AUDIO')).toBe('<p>Mics on</p>');
  });
});

it('makes a new row that is music with no song picked as Rock stores it (issue 499)', async () => {
  const result = await saveDraft({
    channelId: MNL_CHANNEL,
    saveKey: 'draft-2',
    baseOrder: [1, 2, 3],
    fields: [],
    newRows: [{ clientId: 'n1', afterItemId: 1, title: '<p>Altar call</p>', durationMinutes: 4, songItemId: 0 }],
    groups: [],
    moves: [],
    deletes: [],
  });
  expect(result).toMatchObject({ status: 'saved' });
  expect(fakeRock.value((result as { newIds: Record<string, number> }).newIds.n1, 'SONGITEMID')).toBe('0');
});
