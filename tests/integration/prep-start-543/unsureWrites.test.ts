import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import {
  configureStore,
  editorSession,
  fakeRock,
  MNL_CHANNEL,
  seedRunsheets,
} from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { rockGet, rockPatch } from '@/server-actions/internal/rockFetch';

/*
 * Issue 543 D: what the prep start actions do when Rock or the change log leave something unsure.
 * The actions are loaded inside each test, so a build without them fails the test, not the file.
 */

jest.mock('@/server-actions/internal/redisClient', () =>
  jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRedis').fakeRedisClient,
);
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/internal/rockFetch', () => {
  const { rockFetchMock } = jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock');
  return { ...rockFetchMock, rockGet: jest.fn(rockFetchMock.rockGet), rockPatch: jest.fn() };
});

const originalEnv = { ...process.env };
const originalFetch = global.fetch;
const actions = () => import('@/server-actions/v3/prep/prepStart');
const channel = () => fakeRock.channels.get(MNL_CHANNEL) as { ForeignKey?: string | null };
const applyPatch = async (url: string, body: unknown) => {
  await fakeRock.patch(url, body);
  Object.assign(channel(), body);
};
const save = async (start: string, baseValue: string | null = null) =>
  (await actions()).savePrepStart({ channelId: MNL_CHANNEL, baseValue, start });
const undo = async (baseValue: string | null, restore: string | null) =>
  (await actions()).undoPrepStart({ channelId: MNL_CHANNEL, baseValue, restore });

beforeEach(() => {
  jest.clearAllMocks();
  seedRunsheets(); // MNL Service // August 16, 2026 // 10AM, nothing stored
  jest.mocked(rockPatch).mockImplementation(applyPatch as never);
  jest.mocked(getRockSession).mockResolvedValue(editorSession('MNL'));
});

afterEach(() => {
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
});

describe('a write Rock took but could not be read back', () => {
  it('is not called saved, and still gets its one history entry, also after sending it again', async () => {
    const store = configureStore();
    jest.mocked(rockPatch).mockImplementationOnce((async (url: string, body: unknown) => {
      await applyPatch(url, body);
      jest.mocked(rockGet).mockRejectedValueOnce(new Error('Rock API error: 503') as never);
    }) as never);

    await expect(save('07:30')).resolves.toEqual({
      status: 'failed',
      reason: 'rock-error',
      error: 'The prep start may have been saved. Reload to check.',
    });
    await expect(save('07:30')).resolves.toMatchObject({ status: 'saved', stored: '7:30:00 AM' });
    expect(store.appended.map((entry) => entry.p_entries.map((row: { summary: string }) => row.summary))).toEqual([
      ['Prep start moved from 9:00 AM to 7:30 AM'],
    ]);
  });
});

describe('a value the change log did not produce', () => {
  it('is not put back over by an old log entry', async () => {
    configureStore();
    channel().ForeignKey = '11:00:00 AM';
    await save('07:30', '11:00:00 AM');
    channel().ForeignKey = '6:00:00 AM'; // the classic editor, unlogged
    fakeRock.writes = [];
    await expect(undo('6:00:00 AM', '11:00:00 AM')).resolves.toMatchObject({ status: 'failed', reason: 'rejected' });
    expect(fakeRock.writes).toEqual([]);
  });

  it('is named to nobody on a clash', async () => {
    configureStore();
    await save('08:00');
    channel().ForeignKey = '6:00:00 AM';
    await expect(save('07:00')).resolves.toMatchObject({ status: 'conflict', theirs: { stored: '6:00:00 AM' }, by: null });
  });
});
