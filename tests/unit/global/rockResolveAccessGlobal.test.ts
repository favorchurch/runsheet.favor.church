import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { rockResolveAccess } from '@/server-actions/internal/rockResolveAccess';
import { fetchGlobalScheduleIds } from '@/server-actions/v3/global/rockGlobalSchedules';

jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: jest.fn(async () => ({ hit: false })),
  writeRockObjectCache: jest.fn(async () => undefined),
}));
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({
  assertAuthenticated: jest.fn(async () => undefined),
}));
jest.mock('@/server-actions/internal/rockKidsSchedules', () => ({
  fetchKidsScheduleIds: jest.fn(async () => new Set<number>()),
}));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({
  fetchGrowSchedules: jest.fn(async () => []),
}));
jest.mock('@/server-actions/v3/global/rockGlobalSchedules', () => ({
  fetchGlobalScheduleIds: jest.fn(async () => new Set<number>([801])),
}));

const mockFetchGlobalScheduleIds = jest.mocked(fetchGlobalScheduleIds);

function rockResponse(value: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    text: async () => JSON.stringify(value),
  } as Response;
}

describe('rockResolveAccess Global rostered viewer keys', () => {
  const mockFetch = jest.fn<typeof fetch>();

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = mockFetch;
    mockFetchGlobalScheduleIds.mockResolvedValue(new Set<number>([801]));

    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^.*\/api/, '');
      if (path === '/People') {
        return rockResponse([{ Id: 501, FirstName: 'Vol', LastName: 'Global', Email: 'vol@favor.church', PrimaryCampusId: 1 }]);
      }
      if (path === '/GroupMembers') return rockResponse([]);
      if (path === '/PersonAlias') return rockResponse([{ Id: 9001 }]);
      if (path === '/Attendances') {
        return rockResponse([
          { OccurrenceId: 7001, CampusId: null, StartDateTime: '2026-12-20T18:00:00' },
          // Campusless attendance on a schedule OUTSIDE 644 must produce no key.
          { OccurrenceId: 7002, CampusId: null, StartDateTime: '2026-12-20T18:00:00' },
        ]);
      }
      if (path === '/AttendanceOccurrences') {
        return rockResponse([
          { Id: 7001, ScheduleId: 801, OccurrenceDate: '2026-12-20T00:00:00', GroupId: 3001 },
          { Id: 7002, ScheduleId: 999, OccurrenceDate: '2026-12-20T00:00:00', GroupId: 3002 },
        ]);
      }
      if (path === '/Schedules') {
        return rockResponse([
          { Id: 801, iCalendarContent: '', WeeklyTimeOfDay: '18:00:00' },
          { Id: 999, iCalendarContent: '', WeeklyTimeOfDay: '18:00:00' },
        ]);
      }
      if (path === '/Groups') {
        return rockResponse([
          { Id: 3001, CampusId: null, IsActive: true },
          { Id: 3002, CampusId: null, IsActive: true },
        ]);
      }
      return rockResponse([]);
    });
  });

  it('grants global:<scheduleId>:<YYYY-MM-DD> for a schedule under 644 without emitting any campus key', async () => {
    const resolved = await rockResolveAccess([501]);
    expect(resolved.rosterLookupFailed).toBe(false);
    expect(resolved.rolesMap.rosteredViewer).toEqual(['global:801:2026-12-20']);
    expect(resolved.access.runsheetCampuses).toEqual([]);
    expect(resolved.access.runsheetEditCampuses).toEqual([]);
  });

  it('sets rosterLookupFailed and emits no rosteredViewer keys when fetchGlobalScheduleIds fails', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockFetchGlobalScheduleIds.mockRejectedValueOnce(new Error('Rock 503'));

    const resolved = await rockResolveAccess([501]);
    expect(resolved.rosterLookupFailed).toBe(true);
    expect(resolved.partial).toBe(true);
    expect(resolved.rolesMap.rosteredViewer).toBeUndefined();
  });
});
