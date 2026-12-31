import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { nextServiceDay } from '@/lib/v3/home/nextServiceDay';
import { editorOf, globalEditor, viewerOf } from '@/lib/v3/services/testSessions';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readGlobalLiveWindow } from '@/server-actions/v3/internal/globalLiveWindow';
import { readLiveWindow } from '@/server-actions/v3/internal/liveWindowSource';
import { onCampusClock } from '@/v3/services/globalRow/campusClock';
import { listServices, type ListServicesResult } from './listServices';

/* Issue 561: a service that runs past midnight stays under Today and on Home until its planned end. */

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn(async () => ({ success: false })) }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({ readRockObjectCache: jest.fn(async () => ({ hit: false })), writeRockObjectCache: jest.fn(async () => undefined) }));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({ requireV3ChannelViewAccess: jest.fn(), POLL_ACCESS: { cachedGrowSchedules: true, cachedChannelName: true } }));
jest.mock('@/server-actions/v3/internal/liveWindowSource', () => ({ readLiveWindow: jest.fn() }));
jest.mock('@/server-actions/v3/internal/globalLiveWindow', () => ({ readGlobalLiveWindow: jest.fn() }));

const NAMES: Record<number, string> = {
  1: 'MNL Watch Night // December 12, 2026 // 11PM',
  2: 'MNL Crowne // December 12, 2026 // 6PM',
  3: 'MNL Crowne // December 13, 2026 // 9AM',
  4: 'MNL Vigil // December 11, 2026 // 11PM',
};
/** Minutes from the midnight that begins the date: 1 ends at 1:30 AM, 2 at 8 PM. */
const WINDOWS: Record<number, { start: number; end: number }> = { 1: { start: 1320, end: 1530 }, 2: { start: 1020, end: 1200 }, 3: { start: 480, end: 660 }, 4: { start: 1320, end: 4000 } };

const session = jest.mocked(getRockSession);
const access = jest.mocked(requireV3ChannelViewAccess);
const window = jest.mocked(readLiveWindow);
const globalWindow = jest.mocked(readGlobalLiveWindow);
const manila = (time: string) => jest.setSystemTime(new Date(`${time}+08:00`));
const channels = (names: Record<number, string>) => {
  jest.mocked(rockGet).mockResolvedValue(Object.entries(names).map(([Id, Name]) => ({ Id: Number(Id), Name })) as never);
  access.mockImplementation(async (id) => ({ allowed: true, channelName: names[id] }) as never);
};
const rows = (result: ListServicesResult) => (result.ok ? result.groups.flatMap((g) => g.services) : []);
const groups = (result: ListServicesResult) => (result.ok ? result.groups.map((g) => [g.key, g.services.map((s) => s.id)]) : null);

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  channels(NAMES);
  window.mockImplementation(async (id) => WINDOWS[id]);
  session.mockResolvedValue(viewerOf('MNL') as never);
});
afterEach(() => {
  jest.useRealTimers();
});

describe('a service running past midnight', () => {
  it('stays under Today and on Home until its planned end, for someone who may only view', async () => {
    manila('2026-12-13T00:15:00');
    const during = await listServices();
    expect(groups(during)).toEqual([['today', [1, 3]]]);
    // Today's own services stay on Home with it.
    expect(nextServiceDay(rows(during), '2026-12-13')).toMatchObject({ date: '2026-12-13', rows: [{ id: 1 }, { id: 3 }] });

    manila('2026-12-13T01:30:00');
    const after = await listServices();
    expect(groups(after)).toEqual([['today', [3]]]);
    expect(nextServiceDay(rows(after), '2026-12-13')).toMatchObject({ date: '2026-12-13', rows: [{ id: 3 }] });
  });

  it('keeps its own day on Home when today has no service, and the next day comes after it', async () => {
    channels({ 1: NAMES[1], 6: 'MNL Crowne // December 20, 2026 // 9AM' });
    manila('2026-12-13T00:15:00');
    expect(nextServiceDay(rows(await listServices()), '2026-12-13')).toMatchObject({ date: '2026-12-12', rows: [{ id: 1 }] });
    manila('2026-12-13T01:30:00');
    expect(nextServiceDay(rows(await listServices()), '2026-12-13')).toMatchObject({ date: '2026-12-20', rows: [{ id: 6 }] });
  });

  it('is not under Archived for a planner while it runs, and is after it', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    manila('2026-12-13T00:15:00');
    expect(groups(await listServices({ archived: true }))).toEqual([['today', [1, 3]], ['archived', [2, 4]]]);
    manila('2026-12-13T01:30:00');
    expect(groups(await listServices({ archived: true }))).toEqual([['today', [3]], ['archived', [1, 2, 4]]]);
  });

  it('reads only the services of the day before, until noon, and only those the person may see', async () => {
    channels({ ...NAMES, 5: 'BNE Late // December 12, 2026 // 11PM' });
    manila('2026-12-13T00:15:00');
    await listServices();
    expect(window.mock.calls.map(([id]) => id)).toEqual([1, 2]);
    window.mockClear();
    access.mockClear();
    manila('2026-12-13T12:00:00');
    await listServices();
    expect(access).not.toHaveBeenCalled();
    expect(window).not.toHaveBeenCalled();
  });

  it('reads only what the asked campus lists', async () => {
    session.mockResolvedValue(globalEditor as never);
    channels({ ...NAMES, 5: 'BNE Late // December 12, 2026 // 11PM' });
    manila('2026-12-13T00:15:00');
    await listServices({ campus: 'BNE' });
    expect(window.mock.calls.map(([id]) => id)).toEqual([5]);
  });

  it('does not wait for a slow Rock: after three seconds the list goes by date, and a late answer changes nothing', async () => {
    session.mockResolvedValue(editorOf('MNL') as never);
    channels({ 1: NAMES[1], 3: NAMES[3] });
    let answer = (_: { start: number; end: number }) => {};
    window.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    manila('2026-12-13T00:15:00');
    const listing = listServices({ archived: true });
    await jest.advanceTimersByTimeAsync(2_900);
    let done = false;
    void listing.then(() => (done = true));
    await jest.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    await jest.advanceTimersByTimeAsync(100);
    const result = await listing;
    expect(groups(result)).toEqual([['today', [3]], ['archived', [1]]]);
    expect(result).toHaveProperty('runningUnread', true);
    const before = JSON.stringify(result);
    answer(WINDOWS[1]);
    await jest.advanceTimersByTimeAsync(0);
    expect(JSON.stringify(result)).toBe(before);
  });

  it.each([
    ['its times cannot be read', true, () => window.mockRejectedValue(new Error('Rock is down'))],
    ['its times are gone', true, () => window.mockResolvedValue(null)],
    ['its access cannot be read', true, () => access.mockResolvedValue({ allowed: false, error: 'Try again' } as never)],
    ['it may no longer be seen', false, () => access.mockResolvedValue({ allowed: false, error: 'No access', notFound: true } as never)],
    ['it was renamed meanwhile', false, () => access.mockResolvedValue({ allowed: true, channelName: 'MNL Other // December 12, 2026 // 11PM' } as never)],
  ])('goes by its date when %s, and the list still loads and says what it could not read', async (_what, unread, given) => {
    given();
    manila('2026-12-13T00:15:00');
    const result = await listServices();
    expect(groups(result)).toEqual([['today', [3]]]);
    expect('runningUnread' in result).toBe(unread);
  });
});

describe('a Global service running past midnight', () => {
  const PRAYER = { 7: 'Global Prayer Night // December 12, 2026 // 9PM' };

  it('stays under Today on the clock of each campus where its date is over', async () => {
    channels(PRAYER);
    globalWindow.mockResolvedValue({ start: 1260, end: 1470 });
    // 23:15 in Manila is 1:15 AM on the 13th in Brisbane, where it began at 11 PM on the 12th.
    manila('2026-12-12T23:15:00');
    const inManila = await listServices({ campus: 'MNL' });
    expect(groups(inManila)).toEqual([['today', [7]]]);
    expect(groups(await listServices({ campus: 'BNE' }))).toEqual([['today', [7]]]);
    // The page can turn to another campus without another read.
    expect(onCampusClock(inManila.ok ? inManila.groups : [], 'BNE').map((g) => [g.key, g.services[0].date])).toEqual([['today', '2026-12-12']]);

    expect(onCampusClock(inManila.ok ? inManila.groups : [], 'BNE')[0].services[0].fromYesterday).toBe(true);
    expect(rows(inManila)[0].fromYesterday).toBeUndefined();

    manila('2026-12-13T00:30:00');
    expect(groups(await listServices({ campus: 'MNL' }))).toEqual([]);
  });

  it('is of today, not of the day before, on a clock where its date is today', async () => {
    channels({ 8: 'Global Watch Night // December 12, 2026 // 11PM' });
    globalWindow.mockResolvedValue({ start: 1380, end: 1530 });
    manila('2026-12-13T00:30:00');
    const inBrisbane = await listServices({ campus: 'BNE' });
    expect(rows(inBrisbane)[0]).toMatchObject({ group: 'today', date: '2026-12-13' });
    expect(rows(inBrisbane)[0].fromYesterday).toBeUndefined();
    const back = onCampusClock(inBrisbane.ok ? inBrisbane.groups : [], 'MNL');
    expect(back[0]).toMatchObject({ key: 'today', services: [{ date: '2026-12-12', fromYesterday: true }] });
    expect(onCampusClock(back, 'BNE')[0].services[0].fromYesterday).toBeUndefined();
  });

  it('is not read while its date is today everywhere', async () => {
    channels(PRAYER);
    manila('2026-12-12T21:30:00');
    await listServices();
    expect(globalWindow).not.toHaveBeenCalled();
  });
});
