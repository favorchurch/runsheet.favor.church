import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockDelete, rockGet, rockPatch, rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import { rockSearchEvents } from './rockSearchEvents';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  rockPost: jest.fn(),
  rockPatch: jest.fn(),
  rockDelete: jest.fn(),
  rockPut: jest.fn(),
}));

const mockSession = jest.mocked(getRockSession);
const mockGet = jest.mocked(rockGet);
const writes = [jest.mocked(rockPost), jest.mocked(rockPatch), jest.mocked(rockDelete), jest.mocked(rockPut)];

const CHANNELS = [
  { Id: 501, Name: 'MNL Leaders Night // December 20, 2026 // 7PM' },
  { Id: 502, Name: 'BNE Leaders Night // December 20, 2026 // 7PM' },
  { Id: 503, Name: 'MNL // Runsheet Master Template' },
  { Id: 504, Name: 'MNL Leaders Night // December 1, 2025 // 7PM' },
];

// 171 ALL EVENTS > 305 Manila (314 Recurring, 481 One-off, 483 Grow > 600), 306 Brisbane (320).
const CATEGORIES = [
  { Id: 171, ParentCategoryId: null },
  { Id: 305, ParentCategoryId: 171 },
  { Id: 314, ParentCategoryId: 305 },
  { Id: 481, ParentCategoryId: 305 },
  { Id: 483, ParentCategoryId: 305 },
  { Id: 600, ParentCategoryId: 483 },
  { Id: 306, ParentCategoryId: 171 },
  { Id: 320, ParentCategoryId: 306 },
  { Id: 302, ParentCategoryId: 50 },
];

const SCHEDULES = [
  { Id: 900, Name: 'MNL Leaders Night', CategoryId: 481, iCalendarContent: 'DTSTART:20261220T190000' },
  { Id: 901, Name: 'MNL Leaders Night', CategoryId: 481, iCalendarContent: 'DTSTART:20261220T210000' },
  { Id: 902, Name: 'Grow Leaders Night', CategoryId: 600, iCalendarContent: 'DTSTART:20261220T190000' },
  { Id: 903, Name: 'BNE Leaders Night', CategoryId: 320, iCalendarContent: 'DTSTART:20261220T190000' },
  { Id: 904, Name: 'MNL Sunday Leaders Night', CategoryId: 302, iCalendarContent: 'DTSTART:20261220T190000' },
];

function scheduleFilter(): string {
  const call = mockGet.mock.calls.find((c) => c[0] === '/Schedules');
  return String((call?.[1] as any)?.$filter ?? '');
}

function principal(opts: { view: string[]; edit: string[]; editor: boolean }) {
  return {
    rolesMap: opts.editor ? { editor: ['e'], viewer: ['e'] } : { viewer: ['v'] },
    access: { runsheetCampuses: opts.view, runsheetEditCampuses: opts.edit },
  } as any;
}

describe('rockSearchEvents', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ now: new Date('2026-12-10T02:00:00Z'), doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask'] });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockGet.mockImplementation((async (url: string, params?: Record<string, unknown>) => {
      if (url === '/ContentChannels') return CHANNELS;
      if (url === '/Categories') return CATEGORIES;
      if (url === '/Schedules') {
        const ids = [...String(params?.$filter ?? '').matchAll(/CategoryId eq (\d+)/g)].map((m) => Number(m[1]));
        return SCHEDULES.filter((s) => ids.includes(s.CategoryId));
      }
      return [];
    }) as any);
  });

  afterEach(() => {
    try {
      // Search is read-only.
      for (const w of writes) expect(w).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
      jest.restoreAllMocks();
    }
  });

  it('lets a viewer search their campus: Runsheet events first, then Rock occurrences', async () => {
    mockSession.mockResolvedValue(principal({ view: ['MNL'], edit: [], editor: false }));

    const result = await rockSearchEvents({ campus: 'MNL', query: 'leaders night', date: '2026-12-20' });

    expect(result.success).toBe(true);
    expect(result.matches.map((m) => m.source)).toEqual(['runsheet', 'rock']);
    const [runsheet, rock] = result.matches;
    expect(runsheet.sessions.map((s) => s.channelId)).toEqual([501]);
    expect(rock.date).toBe('2026-12-20');
    expect(rock.sessions.map((s) => [s.scheduleId, s.normalizedTime, s.hasRunsheet, s.channelId])).toEqual([
      [900, '7PM', true, 501],
      [901, '9PM', false, undefined],
    ]);
  });

  it('never returns another campus, a master template, or a past runsheet', async () => {
    mockSession.mockResolvedValue(principal({ view: ['ALL'], edit: [], editor: false }));

    const result = await rockSearchEvents({ campus: 'MNL', query: 'leaders night' });

    const channelIds = result.matches.flatMap((m) => m.sessions.map((s) => s.channelId)).filter(Boolean);
    expect(channelIds).not.toContain(502);
    expect(channelIds).not.toContain(503);
    expect(channelIds).not.toContain(504);
    expect(result.matches.every((m) => m.campus === 'MNL')).toBe(true);
  });

  it('lists only the Runsheet channels the existing view filters allow (rostered-only viewer)', async () => {
    const inner = mockGet.getMockImplementation()!;
    mockGet.mockImplementation((async (url: string, params?: Record<string, unknown>) =>
      url === '/ContentChannels'
        ? [...CHANNELS, { Id: 505, Name: 'MNL Prayer Night // December 20, 2026 // 9PM' }]
        : inner(url, params as any)) as any);
    mockSession.mockResolvedValue({
      rolesMap: { rosteredViewer: ['MNL:2026-12-20:19:00:00'] },
      access: { runsheetCampuses: ['MNL'] },
    } as any);

    const result = await rockSearchEvents({ campus: 'MNL', query: 'night', date: '2026-12-20' });

    expect(result.success).toBe(true);
    const runsheetIds = result.matches
      .filter((m) => m.source === 'runsheet')
      .flatMap((m) => m.sessions.map((x) => x.channelId));
    expect(runsheetIds).toEqual([501]);
  });

  it('reads Rock schedules only under the campus event root, Grow Courses excluded', async () => {
    mockSession.mockResolvedValue(principal({ view: ['MNL'], edit: ['MNL'], editor: true }));

    await rockSearchEvents({ campus: 'MNL', query: 'leaders' });

    const ids = [...scheduleFilter().matchAll(/CategoryId eq (\d+)/g)].map((m) => Number(m[1])).sort();
    expect(ids).toEqual([305, 314, 481]);
    expect(scheduleFilter()).toMatch(/^IsActive eq true and /);
  });

  it('rejects a BNE editor searching MNL before reading any Rock data', async () => {
    mockSession.mockResolvedValue(principal({ view: ['BNE'], edit: ['BNE'], editor: true }));

    const result = await rockSearchEvents({ campus: 'MNL', query: 'leaders night' });

    expect(result.success).toBe(false);
    expect(result.matches).toEqual([]);
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('rejects a session without runsheet access', async () => {
    mockSession.mockResolvedValue({ rolesMap: {}, access: { runsheetCampuses: ['MNL'] } } as any);

    const result = await rockSearchEvents({ campus: 'MNL', query: 'leaders night' });

    expect(result.success).toBe(false);
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('rejects an unknown campus and an invalid date', async () => {
    mockSession.mockResolvedValue(principal({ view: ['ALL'], edit: [], editor: false }));

    expect((await rockSearchEvents({ campus: 'XYZ' as any, query: 'x' })).success).toBe(false);
    expect((await rockSearchEvents({ campus: 'MNL', query: 'x', date: '2026-02-30' })).success).toBe(false);
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('drops Rock occurrences far from the target date', async () => {
    mockSession.mockResolvedValue(principal({ view: ['MNL'], edit: [], editor: false }));

    const result = await rockSearchEvents({ campus: 'MNL', query: 'leaders night', date: '2027-03-01' });

    expect(result.matches.filter((m) => m.source === 'rock')).toEqual([]);
  });
});
