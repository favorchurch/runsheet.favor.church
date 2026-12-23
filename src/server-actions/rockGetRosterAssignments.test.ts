import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { clearRosterScheduleMapCache } from '@/server-actions/internal/rockRosterQueries';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { channelRosterKey } from '@/lib/rosterAccess';
import { rockGetRosterAssignments } from './rockGetRosterAssignments';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn() }));

const mockSession = jest.mocked(getRockSession);
const mockRockGet = jest.mocked(rockGet);

const SESSION = {
  rolesMap: { editor: ['7001'] },
  access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
} as any;

/** Group locations + services, as `/GroupLocations?$expand=Schedules,Location` returns them. */
function groupLocations() {
  return [
    {
      GroupId: 19100,
      LocationId: 475,
      Location: { Id: 475, Name: 'Service Director' },
      Schedules: [{ Id: 565, Name: 'MNL Crowne 3PM' }],
    },
  ];
}

describe('rockGetRosterAssignments', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // The group/schedule map is cached per process; without this a test
    // inherits the previous test's Rock fixtures.
    clearRosterScheduleMapCache();
    mockSession.mockResolvedValue(SESSION);
  });

  it('reports unlinked for a non-MNL runsheet without calling Rock', async () => {
    const res = await rockGetRosterAssignments('BNE Service // September 27, 2026 // 10AM');
    expect(res).toMatchObject({ success: true, linked: false, roles: [] });
    expect(mockRockGet).not.toHaveBeenCalled();
  });

  it('returns confirmed and pending people, excluding declines', async () => {
    mockRockGet
      .mockResolvedValueOnce(groupLocations() as any) // 19100
      .mockResolvedValueOnce([] as any) // 19109
      .mockResolvedValueOnce([] as any) // 19095
      .mockResolvedValueOnce([] as any) // 19096
      .mockResolvedValueOnce([] as any) // 19144
      .mockResolvedValueOnce([{ Id: 900, GroupId: 19100, LocationId: 475 }] as any) // occurrences
      .mockResolvedValueOnce([
        // RSVP 1 = Yes (confirmed), 3 = Unknown (pending), 0 = No (declined).
        { Id: 1, OccurrenceId: 900, RSVP: 1, PersonAliasId: 5010, RequestedToAttend: true },
        { Id: 2, OccurrenceId: 900, RSVP: 0, PersonAliasId: 5020, RequestedToAttend: true },
      ] as any) // attendances
      .mockResolvedValueOnce([{ Id: 5010, PersonId: 10 }] as any) // person aliases
      .mockResolvedValueOnce([{ Id: 10, NickName: 'Juan', LastName: 'Dela Cruz' }] as any); // people

    const res = await rockGetRosterAssignments('MNL Crowne // September 27, 2026 // 3PM');

    expect(res.linked).toBe(true);
    expect(res.scheduleId).toBe(565);
    expect(res.isoDate).toBe('2026-09-27');
    expect(res.roles.find((r) => r.roleTitle === 'Roster: Service Director')?.people).toEqual([
      { personId: 10, name: 'Juan Dela Cruz', initials: 'JD', hasPhoto: false },
    ]);
    // The ids the runsheet's Rock links are built from, with no extra Rock read.
    expect(res.roles.find((r) => r.roleTitle === 'Roster: Service Director')).toMatchObject({
      groupId: 19100,
      locationIds: [475],
    });
  });

  it('shows accepted, maybe and unanswered people, and hides only declines', async () => {
    mockRockGet
      .mockResolvedValueOnce(groupLocations() as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([{ Id: 900, GroupId: 19100, LocationId: 475 }] as any)
      .mockResolvedValueOnce([
        { Id: 1, OccurrenceId: 900, RSVP: 1, PersonAliasId: 5010, RequestedToAttend: true }, // Yes
        { Id: 2, OccurrenceId: 900, RSVP: 3, PersonAliasId: 5020, RequestedToAttend: true }, // Unknown / pending
        { Id: 3, OccurrenceId: 900, RSVP: 2, PersonAliasId: 5030, RequestedToAttend: true }, // Maybe
        { Id: 4, OccurrenceId: 900, RSVP: 0, PersonAliasId: 5040, RequestedToAttend: true }, // No / declined
      ] as any)
      .mockResolvedValueOnce([
        { Id: 5010, PersonId: 10 },
        { Id: 5020, PersonId: 20 },
        { Id: 5030, PersonId: 30 },
      ] as any)
      .mockResolvedValueOnce([
        { Id: 10, NickName: 'Accepted', LastName: 'Volunteer' },
        { Id: 20, NickName: 'Pending', LastName: 'Volunteer' },
        { Id: 30, NickName: 'Maybe', LastName: 'Volunteer' },
      ] as any);

    const res = await rockGetRosterAssignments('MNL Crowne // September 27, 2026 // 3PM');

    expect(
      res.roles.find((r) => r.roleTitle === 'Roster: Service Director')?.people.map((p) => p.name),
    ).toEqual(['Accepted Volunteer', 'Pending Volunteer', 'Maybe Volunteer']);
  });

  it('never asks Rock for a filter long enough to trip the 100-node OData limit', async () => {
    mockRockGet
      .mockResolvedValueOnce(groupLocations() as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any);

    await rockGetRosterAssignments('MNL Crowne // September 27, 2026 // 3PM');

    const occurrenceCalls = mockRockGet.mock.calls.filter(
      (c) => c[0] === '/AttendanceOccurrences',
    );
    expect(occurrenceCalls.length).toBeGreaterThan(0);
    for (const call of occurrenceCalls) {
      const filter = String((call[1] as any).$filter);
      // The group OR-chain on top of the location chain is what blew the limit.
      expect(filter).not.toContain('GroupId eq');
      expect((filter.match(/ or /g) || []).length).toBeLessThan(10);
    }
  });

  it('omits roles whose location does not carry this schedule', async () => {
    // Only Service Director (475) is attached to schedule 565 here, so the other
    // nine roles must not appear at all — the card falls back to free text for them.
    mockRockGet
      .mockResolvedValueOnce(groupLocations() as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any) // no occurrences
      .mockResolvedValueOnce([] as any);

    const res = await rockGetRosterAssignments('MNL Crowne // September 27, 2026 // 3PM');

    expect(res.roles.map((r) => r.roleTitle)).toEqual(['Roster: Service Director']);
  });

  it('keeps a linked role that simply has nobody rostered', async () => {
    mockRockGet
      .mockResolvedValueOnce(groupLocations() as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any);

    const res = await rockGetRosterAssignments('MNL Crowne // September 27, 2026 // 3PM');

    // Present with an empty list — linked but unfilled, not unlinked.
    expect(res.roles).toEqual([{ roleTitle: 'Roster: Service Director', groupId: 19100, locationIds: [475], people: [] }]);
  });

  it('marks a non-MNL runsheet as not Rock-managed, so it keeps its free-text card', async () => {
    const res = await rockGetRosterAssignments('BNE Service // September 27, 2026 // 10AM');
    expect(res).toMatchObject({ success: true, rockManaged: false, linked: false });
  });

  it('is Rock-managed but unlinked when no Group Scheduler team carries the schedule', async () => {
    // A CIW-style service: MNL, but none of the five teams roster it, so there
    // is no roster to show and none to attach.
    mockRockGet
      .mockResolvedValueOnce([
        { GroupId: 19100, LocationId: 475, Schedules: [{ Id: 565, Name: 'MNL Crowne 3PM' }] },
      ] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any);

    const res = await rockGetRosterAssignments('MNL CIW // September 27, 2026 // 3PM');

    expect(res).toMatchObject({ success: true, rockManaged: true, linked: false, roles: [] });
  });

  it('stays Rock-managed but not "no roster" when the Rock read fails', async () => {
    // success:false is what keeps the card visible on a transient Rock error —
    // hiding a roster the team is about to use would be the worse failure.
    mockRockGet.mockRejectedValue(new Error('Rock API error: 500'));
    const res = await rockGetRosterAssignments('MNL Crowne // September 27, 2026 // 3PM');
    expect(res).toMatchObject({ success: false, rockManaged: true, linked: false });
  });

  it('fails soft when Rock throws', async () => {
    mockRockGet.mockRejectedValue(new Error('Rock API error: 500'));
    const res = await rockGetRosterAssignments('MNL Crowne // September 27, 2026 // 3PM');
    expect(res.success).toBe(false);
    expect(res.roles).toEqual([]);
    expect(res.error).toBe('Could not read the roster from Rock.');
  });

  it('denies a session with no runsheet view access', async () => {
    mockSession.mockResolvedValueOnce({ rolesMap: {}, access: { runsheetCampuses: [] } } as any);
    const res = await rockGetRosterAssignments('MNL Crowne // September 27, 2026 // 3PM');
    expect(res.success).toBe(false);
    expect(mockRockGet).not.toHaveBeenCalled();
  });
});

describe('rockGetRosterAssignments campus scoping', () => {
  const MNL_CHANNEL = 'MNL Crowne // September 27, 2026 // 3PM';
  const BNE_CHANNEL = 'BNE Service // September 27, 2026 // 10AM';
  const GROW_CHANNEL = 'MNL Grow - Bible Essentials // September 29, 2026 // 7PM';
  const DENIED = 'You do not have access to this runsheet.';

  const campusUser = (campus: string) => ({
    rolesMap: { editor: ['7001'] },
    access: { runsheetCampuses: [campus], runsheetEditCampuses: [campus] },
  });
  const PERSONAS: Record<string, any> = {
    MNL: campusUser('MNL'),
    BNE: campusUser('BNE'),
    SEL: campusUser('SEL'),
    Global: { rolesMap: { editor: ['7001'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] } },
    'GLB view-only': { rolesMap: { viewer: ['7002'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: [] } },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    clearRosterScheduleMapCache();
    mockRockGet.mockResolvedValue([] as any);
    jest.mocked(fetchGrowSchedules).mockResolvedValue([
      { id: 477, name: 'MNL Grow - Bible Essentials', iCalendarContent: '' },
    ]);
  });

  it.each([
    ['MNL', true],
    ['BNE', false],
    ['SEL', false],
    ['Global', true],
    ['GLB view-only', true],
  ])('%s user reading an MNL roster: allowed=%s', async (persona, allowed) => {
    mockSession.mockResolvedValue(PERSONAS[persona]);

    const res = await rockGetRosterAssignments(MNL_CHANNEL);

    if (allowed) {
      expect(res).toMatchObject({ success: true, rockManaged: true });
      expect(mockRockGet).toHaveBeenCalled();
    } else {
      expect(res).toMatchObject({ success: false, linked: false, scheduleId: null, roles: [], error: DENIED });
      expect(mockRockGet).not.toHaveBeenCalled();
    }
  });

  // Pre-existing: Rock rosters only MNL, so a BNE runsheet is answered before
  // the session is read and never carries roster data for anyone.
  it.each(Object.keys(PERSONAS))('%s user gets no roster data for a BNE runsheet', async (persona) => {
    mockSession.mockResolvedValue(PERSONAS[persona]);

    const res = await rockGetRosterAssignments(BNE_CHANNEL);

    expect(res).toMatchObject({ rockManaged: false, linked: false, roles: [] });
    expect(mockSession).not.toHaveBeenCalled();
    expect(mockRockGet).not.toHaveBeenCalled();
  });

  it.each([
    [['BNE', 'MNL'], 1, true],
    [['SEL', 'MNL'], 1, true],
    [['BNE', 'SEL'], 2, false],
    [['BNE', 'MNL'], 2, false],
  ])('a viewer of %j with home campus %s reading MNL roster: allowed=%s', async (campuses, campusId, allowed) => {
    mockSession.mockResolvedValue({
      contact: { campusId },
      rolesMap: { viewer: ['7002'] },
      access: { runsheetCampuses: campuses, runsheetEditCampuses: [] },
    } as any);

    const res = await rockGetRosterAssignments(MNL_CHANNEL);

    expect(res.success).toBe(allowed);
    expect(mockRockGet).toHaveBeenCalledTimes(allowed ? 5 : 0);
  });

  it('lets a rostered volunteer read the roster of the service they are rostered on, and no other', async () => {
    mockSession.mockResolvedValue({
      rolesMap: { rosteredViewer: [channelRosterKey(MNL_CHANNEL)!] },
      contact: { campusId: 1 },
      access: { runsheetCampuses: [], runsheetEditCampuses: [] },
    } as any);

    expect(await rockGetRosterAssignments(MNL_CHANNEL)).toMatchObject({ success: true });
    const other = await rockGetRosterAssignments('MNL Crowne // October 4, 2026 // 3PM');
    expect(other).toMatchObject({ success: false, error: DENIED, roles: [] });
  });

  it('lets a Grow viewer read only the Grow occurrence they hold', async () => {
    mockSession.mockResolvedValue({
      rolesMap: { growViewer: ['477:2026-09-29'] },
      contact: { campusId: 1 },
      access: { runsheetCampuses: [], runsheetEditCampuses: [] },
    } as any);

    expect(await rockGetRosterAssignments(GROW_CHANNEL)).toMatchObject({ success: true });
    expect(fetchGrowSchedules).toHaveBeenCalled();
    const otherDate = await rockGetRosterAssignments('MNL Grow - Bible Essentials // October 6, 2026 // 7PM');
    expect(otherDate).toMatchObject({ success: false, error: DENIED });
    expect(await rockGetRosterAssignments(MNL_CHANNEL)).toMatchObject({ success: false, error: DENIED });
  });
});
