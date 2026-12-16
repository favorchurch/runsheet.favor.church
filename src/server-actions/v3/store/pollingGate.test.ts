import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { v3GetChannelAwareness, v3GetSeenMarker, v3HeartbeatPresence, v3PollChannel } from './awareness';
import { v3GetChangeLog } from './changeLog';

jest.mock('server-only', () => ({}));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/v3/internal/postgrestClient', () => ({
  getV3StoreConfig: jest.fn(() => ({ url: 'https://store.test', key: 'k' })),
}));
jest.mock('@/server-actions/v3/internal/storeRepository', () => ({
  upsertChannelPresence: jest.fn(async () => null),
  fetchActiveChannelPresence: jest.fn(async () => []),
  fetchChannelCurrentRevision: jest.fn(async () => 4),
  fetchChannelChangeLog: jest.fn(async () => []),
  fetchChannelSeenMarker: jest.fn(async () => null),
  fetchChannelSeenMarkers: jest.fn(async () => []),
}));

const mockGetRockSession = jest.mocked(getRockSession);
const mockRockGet = jest.mocked(rockGet);

/** A Grow editor with MNL campus view access, so the poll reaches the store and also reads Grow schedules. */
const session = {
  personId: 7,
  personIds: [7],
  contact: { id: 7, fullName: 'Grow Editor' },
  rolesMap: { growEditor: ['19108'], viewer: ['7001'] },
  access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] },
} as any;

const scheduleReads = () => mockRockGet.mock.calls.filter(([url]) => url === '/Schedules');

beforeEach(() => {
  jest.clearAllMocks();
  mockGetRockSession.mockResolvedValue(session);
  mockRockGet.mockImplementation((async (url: string) => {
    if (url.startsWith('/ContentChannels/')) return { Name: 'MNL Service // October 11, 2026 // 10AM', ContentChannelTypeId: 13 };
    return [];
  }) as any);
});

describe('the actions the client calls on a timer add no live Grow schedule reads', () => {
  it('runs several poll ticks (heartbeat and change log) without one uncached schedule read', async () => {
    for (let tick = 1; tick <= 4; tick += 1) {
      const [beat, log] = await Promise.all([
        v3HeartbeatPresence({ channelId: 2291, mode: 'viewing' }),
        v3GetChangeLog(2291, { sinceRevision: tick }),
      ]);
      // The poll really passed the gate and reached the store.
      expect(beat.success).toBe(true);
      expect(log).toMatchObject({ success: true, available: true, currentRevision: 4 });
    }
    // The gate still consults the Grow schedules (a cached read per check), never a live one.
    expect(scheduleReads()).toHaveLength(8);
    expect(scheduleReads().filter(([, , noCache]) => noCache)).toEqual([]);
  });

  it('retries awareness (the start() retry on the timer) without one uncached schedule read', async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const awareness = await v3GetChannelAwareness(2291);
      expect(awareness).toMatchObject({ success: true, available: true });
    }
    expect(scheduleReads()).toHaveLength(3);
    expect(scheduleReads().filter(([, , noCache]) => noCache)).toEqual([]);
  });
});

describe('only the combined poll reads the channel through the cache', () => {
  const channelReads = () => mockRockGet.mock.calls.filter(([url]) => String(url).startsWith('/ContentChannels/'));

  it.each<[string, () => Promise<{ success: boolean }>]>([
    ['version history and Copy Changes (change log)', () => v3GetChangeLog(2291)],
    ['the change log since a revision', () => v3GetChangeLog(2291, { sinceRevision: 1 })],
    ['the heartbeat on opening', () => v3HeartbeatPresence({ channelId: 2291, mode: 'viewing' })],
    ['awareness on opening', () => v3GetChannelAwareness(2291)],
    ['the seen marker', () => v3GetSeenMarker(2291)],
  ])('%s reads the channel live', async (_name, read) => {
    expect((await read()).success).toBe(true);
    expect(channelReads().map(([, , noCache]) => noCache)).toEqual([true]);
  });

  it('after a rename in Rock to another campus, the change log is refused while the cache still holds the old name', async () => {
    mockRockGet.mockImplementation((async (url: string, _params: unknown, noCache?: boolean) =>
      url.startsWith('/ContentChannels/')
        ? { Name: `${noCache ? 'BNE' : 'MNL'} Service // October 11, 2026 // 10AM`, ContentChannelTypeId: 13 }
        : []) as any);
    expect(await v3GetChangeLog(2291)).toMatchObject({ success: false, available: false });
  });

  it('the combined poll checks access once and reaches the store with no live Grow read', async () => {
    const result = await v3PollChannel({ channelId: 2291, mode: 'viewing', sinceRevision: 1 });
    expect(result.presence.success).toBe(true);
    expect(result.changes).toMatchObject({ success: true, available: true, currentRevision: 4 });
    expect(channelReads().map(([, , noCache]) => noCache)).toEqual([false]);
    expect(scheduleReads()).toHaveLength(1);
    expect(scheduleReads().filter(([, , noCache]) => noCache)).toEqual([]);
  });
});
