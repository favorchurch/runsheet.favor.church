import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { requireV3ChannelEditAccess, requireV3ChannelViewAccess } from './channelAccess';

jest.mock('server-only', () => ({}));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));

const mockGetRockSession = jest.mocked(getRockSession);
const mockRockGet = jest.mocked(rockGet);

/** A Grow editor whose campus access decides nothing: only the Grow schedules can grant the channel. */
const growSession = {
  personId: 7,
  personIds: [7],
  contact: { id: 7, fullName: 'Grow Editor' },
  rolesMap: { growEditor: ['19108'] },
  access: { runsheetCampuses: [], runsheetEditCampuses: [] },
} as any;

const scheduleReads = () => mockRockGet.mock.calls.filter(([url]) => url === '/Schedules');

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockGetRockSession.mockResolvedValue(growSession);
  mockRockGet.mockImplementation((async (url: string) => {
    if (url.startsWith('/ContentChannels/')) return { Name: 'Grow 101 // Sunday, 13 December 2026', ContentChannelTypeId: 13 };
    return [];
  }) as any);
});

describe('the Grow date gate reads live schedules', () => {
  it('a view check makes one uncached Grow schedule read', async () => {
    await requireV3ChannelViewAccess(2291);
    expect(scheduleReads()).toHaveLength(1);
    expect(scheduleReads()[0][2]).toBe(true);
  });

  it('an edit check by id makes one uncached Grow schedule read', async () => {
    await assertRunsheetEditAccess(growSession, 2291);
    expect(scheduleReads()).toHaveLength(1);
    expect(scheduleReads()[0][2]).toBe(true);
  });

  it('an edit check by title makes one uncached Grow schedule read for view and edit together', async () => {
    await assertRunsheetEditAccess(growSession, 'Grow 101 // Sunday, 13 December 2026');
    expect(scheduleReads()).toHaveLength(1);
    expect(scheduleReads()[0][2]).toBe(true);
  });

  it('the edit gate of the V3 store makes one uncached read', async () => {
    await requireV3ChannelEditAccess(2291);
    expect(scheduleReads()).toHaveLength(1);
    expect(scheduleReads()[0][2]).toBe(true);
  });

  it('repeated page-open checks each make one uncached read and never more', async () => {
    for (let tick = 1; tick <= 3; tick += 1) {
      await requireV3ChannelViewAccess(2291);
      expect(scheduleReads()).toHaveLength(tick);
    }
    expect(scheduleReads().every(([, , noCache]) => noCache === true)).toBe(true);
  });

  it('a poll check (cachedGrowSchedules) reads the Grow schedules through the cache', async () => {
    const result = await requireV3ChannelViewAccess(2291, { cachedGrowSchedules: true });
    expect(result.allowed).toBe(false);
    expect(scheduleReads()).toHaveLength(1);
    expect(scheduleReads()[0][2]).toBe(false);
  });

  it('a session without a Grow role reads no Grow schedules', async () => {
    mockGetRockSession.mockResolvedValue({ ...growSession, rolesMap: { viewer: ['7001'] } });
    await requireV3ChannelViewAccess(2291);
    expect(scheduleReads()).toHaveLength(0);
  });
});
