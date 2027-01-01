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

describe('the locks of one Save (issue 559)', () => {
  const field = (itemId: number, name: string, value: string) => ({ itemId, field: name, baseValue: fakeRock.value(itemId, name) ?? '', value });
  const draft = (fields: ReturnType<typeof field>[]) => ({ channelId: MNL_CHANNEL, saveKey: 'draft-3', baseOrder: [1, 2, 3], fields, newRows: [], groups: [], moves: [], deletes: [] });

  /** Every lock handed out, how many were asked for at once, and whether each was given back. */
  function watched(answer: (id: string) => boolean | Error = () => true) {
    const seen = { most: 0, asking: 0, renewed: new Map<string, number>(), released: [] as string[], taken: [] as string[] };
    jest.spyOn(fieldLock, 'acquireFieldLock').mockImplementation(async (_channel, itemId, key) => {
      const id = `${itemId}:${key}`;
      seen.asking += 1;
      seen.most = Math.max(seen.most, seen.asking);
      const said = answer(id);
      await new Promise((resolve) => setTimeout(resolve, said === true ? 5 : 0));
      seen.asking -= 1;
      if (said instanceof Error) throw said;
      if (!said) return null;
      seen.taken.push(id);
      return Object.assign(async () => void seen.released.push(id), {
        renew: async () => {
          seen.renewed.set(id, (seen.renewed.get(id) ?? 0) + 1);
          return true;
        },
      });
    });
    return seen;
  }

  it('takes the cells of a delete together, some at a time, and gives every one back', async () => {
    const seen = watched();
    const result = await saveDraft({ ...draft([]), deletes: [1, 2, 3].map((itemId) => ({ itemId, baseFields: {} })) } as never);
    expect(result.status).not.toBe('failed');
    expect(seen.most).toBeGreaterThan(1);
    expect(seen.most).toBeLessThanOrEqual(25);
    expect(seen.released.sort()).toEqual(seen.taken.sort());
  });

  it('renews the lock of the runsheet at every write, and the cells at most every ten seconds', async () => {
    const seen = watched();
    await saveDraft(draft([field(1, 'AUDIO', '<p>One</p>'), field(2, 'AUDIO', '<p>Two</p>'), field(3, 'AUDIO', '<p>Three</p>')]) as never);
    expect(seen.renewed.get('0:section-change')).toBeGreaterThan(1);
    expect(seen.renewed.get('1:AUDIO')).toBe(1);
  });

  it.each<[string, boolean | Error]>([['is held by someone else', false], ['cannot be asked for', new Error('redis')]])('gives back the locks taken beside one that %s, and writes nothing', async (_name, said) => {
    const seen = watched((id) => (id === '1:AUDIO' ? said : true));
    await saveDraft(draft([field(1, 'AUDIO', '<p>One</p>'), field(2, 'AUDIO', '<p>Two</p>')]) as never).catch(() => undefined);
    expect(seen.taken).toContain('2:AUDIO');
    expect(seen.released.sort()).toEqual(seen.taken.sort());
    expect(fakeRock.dataWrites()).toEqual([]);
  });
});
