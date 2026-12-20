import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  buildGlobalChannelDescription,
  buildGlobalRunsheetTitle,
  globalOccurrenceKey,
  globalRunsheetGuid,
  matchGlobalRunsheetTitle,
  parseGlobalChannelCreator,
} from '@/lib/v3/global/identity';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fetchGlobalScheduleIds, fetchGlobalSchedules } from '@/server-actions/v3/global/rockGlobalSchedules';

jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
}));

const mockRockGet = jest.mocked(rockGet);

describe('Global identity and title helpers', () => {
  it('produces a deterministic RFC 9562 v8 Guid for (scheduleId, manilaDate)', () => {
    const g1 = globalRunsheetGuid(801, '2026-12-20');
    const g2 = globalRunsheetGuid(801, '2026-12-20');
    const diffDate = globalRunsheetGuid(801, '2026-12-27');
    const diffSchedule = globalRunsheetGuid(802, '2026-12-20');

    expect(g1).toBe(g2);
    expect(g1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(g1).not.toBe(diffDate);
    expect(g1).not.toBe(diffSchedule);
    expect(globalOccurrenceKey(801, '2026-12-20')).toBe('801:2026-12-20');
  });

  it('rejects invalid schedule ids and dates', () => {
    expect(() => globalRunsheetGuid(0, '2026-12-20')).toThrow();
    expect(() => globalRunsheetGuid(-1, '2026-12-20')).toThrow();
    expect(() => globalRunsheetGuid(801, '2026-02-30')).toThrow();
  });

  it('builds canonical Global titles with Favor time formatting', () => {
    expect(buildGlobalRunsheetTitle('Global Prayer Night', '2026-12-20', '18:00:00')).toBe(
      'Global Prayer Night // December 20, 2026 // 6PM',
    );
    expect(buildGlobalRunsheetTitle('Prayer Night', '2026-12-20', '6:30 PM')).toBe(
      'Global Prayer Night // December 20, 2026 // 6:30PM',
    );
    expect(buildGlobalRunsheetTitle('Prayer Night', '2026-12-20', 'MNL')).toBe(
      'Global Prayer Night // December 20, 2026 // 6PM',
    );
    expect(() => buildGlobalRunsheetTitle('MNL Prayer Night', '2026-12-20', '18:00')).toThrow();
  });

  it('round-trips creator display name in channel Description', () => {
    const desc = buildGlobalChannelDescription('Rico Tiongson');
    expect(desc).toBe('Created by Rico Tiongson');
    expect(parseGlobalChannelCreator(desc)).toBe('Rico Tiongson');
    expect(parseGlobalChannelCreator('')).toBeNull();
    expect(parseGlobalChannelCreator('Podium Hall')).toBeNull();
  });

  it('matches Global titles unambiguously against known Global schedules', () => {
    const schedules = [
      { id: 801, name: 'Global Prayer Night' },
      { id: 802, name: 'Leaders Night' },
    ];
    expect(matchGlobalRunsheetTitle('Global Prayer Night // December 20, 2026 // 6PM', schedules)).toEqual({
      scheduleId: 801,
      date: '2026-12-20',
    });
    expect(matchGlobalRunsheetTitle('Global Leaders Night // December 20, 2026 // 6PM', schedules)).toEqual({
      scheduleId: 802,
      date: '2026-12-20',
    });
    expect(matchGlobalRunsheetTitle('GLB Leaders Night // December 20, 2026 // 6PM', schedules)).toEqual({
      scheduleId: 802,
      date: '2026-12-20',
    });
    expect(matchGlobalRunsheetTitle('MNL Prayer Night // December 20, 2026 // 6PM', schedules)).toBeNull();
    expect(matchGlobalRunsheetTitle('Global Prayer Night', schedules)).toBeNull();
    expect(matchGlobalRunsheetTitle('Global Prayer Night // Not A Date // 6PM', schedules)).toBeNull();
    // Ambiguous colliding prefixes fail closed.
    expect(
      matchGlobalRunsheetTitle('Global Prayer Night // December 20, 2026 // 6PM', [
        { id: 801, name: 'Global Prayer Night' },
        { id: 809, name: 'Prayer Night' },
      ]),
    ).toBeNull();
  });
});

describe('fetchGlobalSchedules & fetchGlobalScheduleIds (category 644 subtree)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reads schedules under category 644 and its descendants, and excludes campusless schedules outside 644', async () => {
    mockRockGet.mockImplementation((async (path: string) => {
      if (path === '/Categories') {
        return [
          { Id: 171, ParentCategoryId: null },
          { Id: 305, ParentCategoryId: 171 },
          { Id: 644, ParentCategoryId: 171 },
          { Id: 700, ParentCategoryId: 644 },
          { Id: 701, ParentCategoryId: 700 },
          { Id: 999, ParentCategoryId: 171 }, // campusless non-Global category
        ];
      }
      if (path === '/Schedules') {
        return [
          { Id: 801, Name: 'Global Prayer Night', CategoryId: 644, IsActive: true, iCalendarContent: '' },
          { Id: 802, Name: 'Global Summit', CategoryId: 701, IsActive: true, iCalendarContent: '' },
          // Inactive Global schedule must be excluded when activeOnly is true.
          { Id: 805, Name: 'Archived Global Night', CategoryId: 644, IsActive: false, iCalendarContent: '' },
          // Uncategorized (CategoryId: null) schedule must NEVER be treated as Global.
          { Id: 806, Name: 'Uncategorized Schedule', CategoryId: null, IsActive: true, iCalendarContent: '' },
          // Even if Rock ever returned a schedule outside 644 (e.g. campusless 999 or 171), filter drops it.
          { Id: 803, Name: 'Campusless Unclassified', CategoryId: 999, IsActive: true, iCalendarContent: '' },
          { Id: 804, Name: 'Root Event', CategoryId: 171, IsActive: true, iCalendarContent: '' },
        ];
      }
      return [];
    }) as never);

    const schedules = await fetchGlobalSchedules({ activeOnly: true });
    expect(schedules.map((s) => s.id)).toEqual([801, 802]);

    // Verify the OData filter targeted only 644 and its descendants (644, 700, 701), never 999 or 171.
    const scheduleCall = mockRockGet.mock.calls.find(([p]) => p === '/Schedules');
    const filter = String((scheduleCall?.[1] as { $filter?: string })?.$filter || '');
    expect(filter).toContain('CategoryId eq 644');
    expect(filter).toContain('CategoryId eq 700');
    expect(filter).toContain('CategoryId eq 701');
    expect(filter).not.toContain('CategoryId eq 999');
    expect(filter).not.toContain('CategoryId eq 171');

    const ids = await fetchGlobalScheduleIds();
    // Includes active + inactive under 644 (801, 802, 805), NEVER CategoryId: null (806) or outside 644 (803, 804).
    expect([...ids].sort((a, b) => a - b)).toEqual([801, 802, 805]);
  });
});
