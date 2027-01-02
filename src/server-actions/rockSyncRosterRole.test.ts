import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { approval } from '@/auth0-hooks/server/callerSession.testkit';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet, rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import { clearRosterScheduleMapCache } from '@/server-actions/internal/rockRosterQueries';
import { WRITE_LOCK_BUSY_MESSAGE, WRITE_LOCK_UNAVAILABLE_MESSAGE, WRITE_LOCK_WAIT_MS } from '@/server-actions/internal/writeLock';
import { claimLease } from '@/server-actions/v3/services/createLease';
import { rockSyncRosterRole } from './rockSyncRosterRole';
import { SIGNED_OUT_SAVE_MESSAGE } from '@/lib/signedOut';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  rockPost: jest.fn(),
  rockPut: jest.fn(),
}));
jest.mock('@/server-actions/v3/services/createLease', () => ({ claimLease: jest.fn() }));

const mockSession = jest.mocked(getRockSession);
const mockRockPut = jest.mocked(rockPut);
const mockRockGet = jest.mocked(rockGet);
const mockClaimLease = jest.mocked(claimLease);

const EDITOR = { rolesMap: { editor: ['7001'] }, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] } } as any;
const VIEWER = { rolesMap: { viewer: ['7001'] }, access: { runsheetCampuses: ['MNL'] } } as any;
/** An editor scoped to another campus entirely. */
const BNE_EDITOR = { rolesMap: { editor: ['7002'] }, access: { runsheetCampuses: ['BNE'], runsheetEditCampuses: ['BNE'] } } as any;
/** A Grow Course Head: an editor, but only of Grow runsheets. */
const GROW_HEAD = { rolesMap: { growEditor: ['19108'] }, access: { runsheetCampuses: [] } } as any;

/** A date comfortably in the future so the past-date guard never fires. */
const FUTURE = 'MNL Crowne // December 27, 2099 // 3PM';
const PAST = 'MNL Crowne // September 27, 2020 // 3PM';

describe('rockSyncRosterRole', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    // The group/schedule map is cached per process; without this a test
    // inherits the previous test's Rock fixtures.
    clearRosterScheduleMapCache();
    mockSession.mockResolvedValue(EDITOR);
    mockClaimLease.mockResolvedValue({
      status: 'held',
      lease: { renew: jest.fn(async () => 'ok' as const), release: jest.fn(async () => undefined) },
    });
  });

  it('refuses a signed-out roster save with a plain message instead of a server error', async () => {
    mockSession.mockRejectedValueOnce(new Error('FORBIDDEN'));
    const res = await rockSyncRosterRole({ channelName: FUTURE, roleTitle: 'Host', personIds: [1] });
    expect(res).toMatchObject({ success: false, status: 403, error: SIGNED_OUT_SAVE_MESSAGE });
    expect(mockRockPut).not.toHaveBeenCalled();
  });

  it('refuses a viewer', async () => {
    mockSession.mockResolvedValueOnce(VIEWER);
    const res = await rockSyncRosterRole({
      channelName: FUTURE,
      roleTitle: 'Roster: Service Director',
      personIds: [10],
    });
    expect(res.success).toBe(false);
    expect(mockRockPut).not.toHaveBeenCalled();
    // Denied at the gate, before any Rock lookup happens.
    expect(mockRockGet).not.toHaveBeenCalled();
  });

  it('refuses an editor scoped to another campus', async () => {
    mockSession.mockResolvedValueOnce(BNE_EDITOR);
    const res = await rockSyncRosterRole({
      channelName: FUTURE,
      roleTitle: 'Roster: Service Director',
      personIds: [10],
    });
    expect(res.success).toBe(false);
    expect(mockRockPut).not.toHaveBeenCalled();
    // Denied at the gate, before any Rock lookup happens.
    expect(mockRockGet).not.toHaveBeenCalled();
  });

  it('refuses a Grow Course Head writing a Sunday service roster', async () => {
    mockSession.mockResolvedValueOnce(GROW_HEAD);
    const res = await rockSyncRosterRole({
      channelName: FUTURE,
      roleTitle: 'Roster: Service Director',
      personIds: [10],
    });
    expect(res.success).toBe(false);
    expect(mockRockPut).not.toHaveBeenCalled();
    // The gate itself reads /Schedules to test the title against Grow
    // Courses; what must never happen is the roster lookup that precedes a
    // write.
    expect(mockRockGet).not.toHaveBeenCalledWith('/GroupLocations', expect.anything());
  });

  it('refuses a runsheet whose date has passed', async () => {
    const res = await rockSyncRosterRole({
      channelName: PAST,
      roleTitle: 'Roster: Service Director',
      personIds: [10],
    });
    expect(res.success).toBe(false);
    expect(res.error).toBe('This runsheet is in the past, so its roster can no longer be changed.');
    expect(mockRockPut).not.toHaveBeenCalled();
  });

  it('refuses an unmapped role', async () => {
    const res = await rockSyncRosterRole({
      channelName: FUTURE,
      roleTitle: 'Roster: Coffee Captain',
      personIds: [10],
    });
    expect(res.success).toBe(false);
    expect(res.error).toBe('This role is not linked to Rock.');
    expect(mockRockPut).not.toHaveBeenCalled();
  });

  it('refuses a role Rock does not schedule for this service', async () => {
    // The runsheet is a Family Night (schedule 35), which the Service Director's
    // team carries but Security (19144, location 748) does not.
    jest.mocked(rockGet)
      .mockResolvedValueOnce([
        { GroupId: 19100, LocationId: 475, Schedules: [{ Id: 35, Name: 'MNL Family Night' }] },
      ] as any) // 19100
      .mockResolvedValueOnce([] as any) // 19109
      .mockResolvedValueOnce([] as any) // 19095
      .mockResolvedValueOnce([] as any) // 19096
      .mockResolvedValueOnce([
        { GroupId: 19144, LocationId: 748, Schedules: [{ Id: 565, Name: 'MNL Crowne 3PM' }] },
      ] as any); // 19144

    const res = await rockSyncRosterRole({
      channelName: 'MNL Family Night // December 27, 2099 // 7PM',
      roleTitle: 'Roster: Security Lead',
      personIds: [10],
    });

    expect(res.success).toBe(false);
    expect(res.error).toBe('Rock does not schedule this role for this service.');
    expect(mockRockPut).not.toHaveBeenCalled();
    expect(jest.mocked(rockPost)).not.toHaveBeenCalled();
  });

  it('schedules both people when a one-slot role is given two, since Rock allows it', async () => {
    jest.mocked(rockGet)
      .mockResolvedValueOnce([
        { GroupId: 19100, LocationId: 475, Schedules: [{ Id: 565, Name: 'MNL Crowne 3PM' }] },
      ] as any) // 19100
      .mockResolvedValueOnce([] as any) // 19109
      .mockResolvedValueOnce([] as any) // 19095
      .mockResolvedValueOnce([] as any) // 19096
      .mockResolvedValueOnce([] as any) // 19144
      // current occupants: none
      .mockResolvedValueOnce([] as any) // occurrences
      // occurrenceIdByLocation
      .mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any)
      // read-back: both now in the role, sharing the one slot
      .mockResolvedValueOnce([{ Id: 100, GroupId: 19100, LocationId: 475 }] as any)
      .mockResolvedValueOnce([
        { Id: 61, OccurrenceId: 100, RSVP: 1, PersonAliasId: 5010, RequestedToAttend: true },
        { Id: 62, OccurrenceId: 100, RSVP: 1, PersonAliasId: 5020, RequestedToAttend: true },
      ] as any)
      .mockResolvedValueOnce([
        { Id: 5010, PersonId: 10 },
        { Id: 5020, PersonId: 20 },
      ] as any)
      .mockResolvedValueOnce([
        { Id: 10, NickName: 'First', LastName: 'Director' },
        { Id: 20, NickName: 'Second', LastName: 'Director' },
      ] as any);

    mockRockPut.mockResolvedValue({} as any);

    const res = await rockSyncRosterRole({
      channelName: FUTURE,
      roleTitle: 'Roster: Service Director',
      personIds: [10, 20],
    });

    expect(res.success).toBe(true);
    expect(res.people).toEqual([
      { personId: 10, name: 'First Director' },
      { personId: 20, name: 'Second Director' },
    ]);
    expect(mockRockPut).toHaveBeenCalledWith('/Attendances/ScheduledPersonAddConfirmed', {
      personId: 10,
      attendanceOccurrenceId: 100,
    });
    expect(mockRockPut).toHaveBeenCalledWith('/Attendances/ScheduledPersonAddConfirmed', {
      personId: 20,
      attendanceOccurrenceId: 100,
    });
  });

  it('never reads back with an empty filter when Rock has no occurrence rows', async () => {
    // Clearing a role that Rock has never opened a slot for: nothing to add and
    // nothing to remove. An unguarded read-back would send `$filter=` and pull
    // every Attendance in Rock back into the picker.
    jest.mocked(rockGet)
      .mockResolvedValueOnce([
        { GroupId: 19100, LocationId: 475, Schedules: [{ Id: 565, Name: 'MNL Crowne 3PM' }] },
      ] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([] as any)
      // occurrenceRows: Rock has no slot open for this role/date yet
      .mockResolvedValueOnce([] as any);

    const res = await rockSyncRosterRole({
      channelName: FUTURE,
      roleTitle: 'Roster: Service Director',
      personIds: [],
    });

    expect(res.success).toBe(true);
    expect(res.people).toEqual([]);
    expect(mockRockPut).not.toHaveBeenCalled();
    expect(mockRockGet).not.toHaveBeenCalledWith(
      '/Attendances',
      expect.objectContaining({ $filter: '' }),
      expect.anything(),
    );
  });

  it('performs removes first then adds and returns updated people', async () => {
    const groupLocations = [
      { GroupId: 19100, LocationId: 475, Schedules: [{ Id: 565, Name: 'MNL Crowne 3PM' }] },
    ];
    jest.mocked(rockGet)
      .mockResolvedValueOnce(groupLocations as any) // 19100
      .mockResolvedValueOnce([] as any) // 19109
      .mockResolvedValueOnce([] as any) // 19095
      .mockResolvedValueOnce([] as any) // 19096
      .mockResolvedValueOnce([] as any) // 19144
      // --- current occupants, via fetchRosterOccupants ---
      .mockResolvedValueOnce([{ Id: 100, GroupId: 19100, LocationId: 475 }] as any) // occurrences
      // RSVP 1 = Yes (confirmed). personId 10 currently holds the role.
      .mockResolvedValueOnce([{ Id: 55, OccurrenceId: 100, RSVP: 1, PersonAliasId: 5010, RequestedToAttend: true }] as any)
      .mockResolvedValueOnce([{ Id: 5010, PersonId: 10 }] as any)
      .mockResolvedValueOnce([{ Id: 10, NickName: 'Old', LastName: 'Person' }] as any)
      // --- occurrenceIdByLocation, for the add ---
      .mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any)
      // --- read-back after the write: personId 20 now holds it ---
      .mockResolvedValueOnce([{ Id: 100, GroupId: 19100, LocationId: 475 }] as any)
      .mockResolvedValueOnce([{ Id: 56, OccurrenceId: 100, RSVP: 1, PersonAliasId: 5020, RequestedToAttend: true }] as any)
      .mockResolvedValueOnce([{ Id: 5020, PersonId: 20 }] as any)
      .mockResolvedValueOnce([{ Id: 20, NickName: 'New', LastName: 'Volunteer' }] as any);

    mockRockPut.mockResolvedValue({} as any);

    const res = await rockSyncRosterRole({
      channelName: FUTURE,
      roleTitle: 'Roster: Service Director',
      personIds: [20],
    });

    expect(res.success).toBe(true);
    expect(res.people).toEqual([{ personId: 20, name: 'New Volunteer' }]);
    expect(mockRockPut).toHaveBeenCalledWith('/Attendances/ScheduledPersonRemove', { attendanceId: 55 });
    expect(mockRockPut).toHaveBeenCalledWith('/Attendances/ScheduledPersonAddConfirmed', {
      personId: 20,
      attendanceOccurrenceId: 100,
    });
  });

  it('omits a removed person whose read-back row lingers with RequestedToAttend=false', async () => {
    // Rock's ScheduledPersonRemove leaves the row behind (RSVP=3, RequestedToAttend=false).
    jest.mocked(rockGet)
      .mockResolvedValueOnce([
        { GroupId: 19100, LocationId: 475, Schedules: [{ Id: 565, Name: 'MNL Crowne 3PM' }] },
      ] as any) // 19100
      .mockResolvedValueOnce([] as any) // 19109
      .mockResolvedValueOnce([] as any) // 19095
      .mockResolvedValueOnce([] as any) // 19096
      .mockResolvedValueOnce([] as any) // 19144
      // current occupants: personId 10 holds the role
      .mockResolvedValueOnce([{ Id: 100, GroupId: 19100, LocationId: 475 }] as any)
      .mockResolvedValueOnce([
        { Id: 55, OccurrenceId: 100, RSVP: 1, PersonAliasId: 5010, RequestedToAttend: true },
      ] as any)
      .mockResolvedValueOnce([{ Id: 5010, PersonId: 10 }] as any)
      .mockResolvedValueOnce([{ Id: 10, NickName: 'Old', LastName: 'Person' }] as any)
      // occurrenceIdByLocation
      .mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any)
      // read-back: the removed row is still returned, now unrequested
      .mockResolvedValueOnce([{ Id: 100, GroupId: 19100, LocationId: 475 }] as any)
      .mockResolvedValueOnce([
        {
          Id: 55,
          OccurrenceId: 100,
          RSVP: 3,
          RequestedToAttend: false,
          ScheduledToAttend: false,
          PersonAliasId: 5010,
        },
      ] as any)
      .mockResolvedValueOnce([{ Id: 5010, PersonId: 10 }] as any)
      .mockResolvedValueOnce([{ Id: 10, NickName: 'Old', LastName: 'Person' }] as any);

    mockRockPut.mockResolvedValue({} as any);

    const res = await rockSyncRosterRole({
      channelName: FUTURE,
      roleTitle: 'Roster: Service Director',
      personIds: [],
    });

    expect(res.success).toBe(true);
    expect(mockRockPut).toHaveBeenCalledWith('/Attendances/ScheduledPersonRemove', { attendanceId: 55 });
    expect(res.people).toEqual([]);
  });

  describe('single-person change', () => {
    const groupReads = () =>
      jest.mocked(rockGet)
        .mockResolvedValueOnce([
          { GroupId: 19100, LocationId: 475, Schedules: [{ Id: 565, Name: 'MNL Crowne 3PM' }] },
        ] as any) // 19100
        .mockResolvedValueOnce([] as any) // 19109
        .mockResolvedValueOnce([] as any) // 19095
        .mockResolvedValueOnce([] as any) // 19096
        .mockResolvedValueOnce([] as any); // 19144

    /** One fetchRosterOccupants read: the role holds each of `ids` (person id N has alias N*100, attendance N). */
    const occupantsRead = (ids: number[]) =>
      jest.mocked(rockGet)
        .mockResolvedValueOnce([{ Id: 100, GroupId: 19100, LocationId: 475 }] as any)
        .mockResolvedValueOnce(
          ids.map((id) => ({ Id: id, OccurrenceId: 100, RSVP: 1, PersonAliasId: id * 100, RequestedToAttend: true })) as any,
        )
        .mockResolvedValueOnce(ids.map((id) => ({ Id: id * 100, PersonId: id })) as any)
        .mockResolvedValueOnce(ids.map((id) => ({ Id: id, NickName: `P${id}`, LastName: 'X' })) as any);

    /** One readTeamMembers read: the role's Rock team is these people. */
    const teamRead = (ids: number[]) =>
      jest.mocked(rockGet)
        .mockResolvedValueOnce(ids.map((id) => ({ Id: id, PersonId: id })) as any)
        .mockResolvedValueOnce(ids.map((id) => ({ Id: id, NickName: `P${id}`, LastName: 'X' })) as any);

    it('refuses a direct add of someone outside the role\'s Rock team, with no Rock write', async () => {
      groupReads();
      occupantsRead([10]);
      jest.mocked(rockGet).mockResolvedValueOnce([] as any);
      teamRead([10, 30]);

      const res = await rockSyncRosterRole({
        channelName: FUTURE,
        roleTitle: 'Roster: Service Director',
        change: { op: 'add', personId: 20 },
      });

      expect(res).toEqual({ success: false, people: [], error: "Only members of this role's Rock team can be added to it." });
      expect(mockRockGet.mock.calls.some(([path]) => path === '/GroupMembers')).toBe(true);
      expect(mockRockPut).not.toHaveBeenCalled();
      expect(rockPost).not.toHaveBeenCalled();
    });

    it('adds one person and leaves the people already on the role untouched', async () => {
      groupReads();
      occupantsRead([10, 30]);
      jest.mocked(rockGet).mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any);
      teamRead([10, 20, 30]);
      occupantsRead([10, 20, 30]);
      mockRockPut.mockResolvedValue({} as any);

      const res = await rockSyncRosterRole({
        channelName: FUTURE,
        roleTitle: 'Roster: Service Director',
        change: { op: 'add', personId: 20 },
      });

      expect(res.success).toBe(true);
      expect(mockRockPut.mock.calls).toEqual([
        ['/Attendances/ScheduledPersonAddConfirmed', { personId: 20, attendanceOccurrenceId: 100 }],
      ]);
    });

    const addPerson20 = () => {
      groupReads();
      occupantsRead([10, 30]);
      jest.mocked(rockGet).mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any);
      teamRead([10, 20, 30]);
      occupantsRead([10, 20, 30]);
      mockRockPut.mockResolvedValue({} as any);
      return rockSyncRosterRole({ channelName: FUTURE, roleTitle: 'Roster: Service Director', change: { op: 'add', personId: 20 } });
    };

    it('adds one person for the website with exactly these requests', async () => {
      await addPerson20();

      const requests = [
        ...mockRockGet.mock.calls.map((call, i) => ({ at: mockRockGet.mock.invocationCallOrder[i], line: `GET ${call[0]}` })),
        ...mockRockPut.mock.calls.map((call, i) => ({ at: mockRockPut.mock.invocationCallOrder[i], line: `PUT ${call[0]}` })),
      ]
        .sort((a, b) => a.at - b.at)
        .map((request) => request.line);
      expect(requests).toEqual([
        'GET /GroupLocations',
        'GET /GroupLocations',
        'GET /GroupLocations',
        'GET /GroupLocations',
        'GET /GroupLocations',
        'GET /AttendanceOccurrences',
        'GET /Attendances',
        'GET /PersonAlias',
        'GET /People',
        'GET /AttendanceOccurrences',
        'GET /GroupMembers',
        'GET /People',
        'PUT /Attendances/ScheduledPersonAddConfirmed',
        'GET /AttendanceOccurrences',
        'GET /Attendances',
        'GET /PersonAlias',
        'GET /People',
      ]);
      expect(rockPost).not.toHaveBeenCalled();
    });

    type Opts = Parameters<typeof runAsCaller>[2];
    const asCaller = <T>(opts: Opts, work: () => Promise<T>) =>
      runAsCaller({ personId: 1, personIds: [1] } as CallerSession, work, opts);

    it.each<[string, Opts, RegExp]>([
      ['the read lane', { change: approval(20) }, /Rock writes are not available/],
      ['no approved list', { writes: true }, /nothing was sent/],
      ['another person approved', { writes: true, change: approval(30) }, /nothing was sent/],
    ])('writes nothing for a caller with %s', async (_case, lane, message) => {
      const res = await asCaller(lane, addPerson20);

      expect(res.success).toBe(false);
      expect(res.error).toMatch(message);
      expect(res.ownMessage).toBe('refused');
      if (_case === 'the read lane') expect(mockClaimLease).not.toHaveBeenCalled();
      expect(mockRockPut).not.toHaveBeenCalled();
      expect(rockPost).not.toHaveBeenCalled();
    });

    it('refuses a send before it opens a slot for the add, so nothing is opened or written', async () => {
      groupReads();
      occupantsRead([10, 30]);
      jest.mocked(rockGet).mockResolvedValueOnce([] as any); // no occurrence open for this role yet
      teamRead([10, 20, 30]);
      mockRockPut.mockResolvedValue({} as any);

      const res = await asCaller({ writes: true }, () =>
        rockSyncRosterRole({ channelName: FUTURE, roleTitle: 'Roster: Service Director', change: { op: 'add', personId: 20 } }),
      );

      expect(res).toEqual({ success: false, people: [], error: expect.stringMatching(/nothing was sent/), ownMessage: 'refused' });
      expect(rockPost).not.toHaveBeenCalled();
      expect(mockRockPut).not.toHaveBeenCalled();
    });

    it('adds the approved person for a caller', async () => {
      const res = await asCaller({ writes: true, change: approval(20) }, addPerson20);

      expect(res.success).toBe(true);
      expect(mockRockPut.mock.calls).toEqual([
        ['/Attendances/ScheduledPersonAddConfirmed', { personId: 20, attendanceOccurrenceId: 100 }],
      ]);
    });

    it.each([[[20]], [[30]], [[20, 30, 40]]])(
      'checks everyone added as one list before removing anyone (approved %j)',
      async (approved) => {
        groupReads();
        occupantsRead([10]);
        jest.mocked(rockGet).mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any);

        const res = await asCaller({ writes: true, change: approval(...approved) }, () =>
          rockSyncRosterRole({ channelName: FUTURE, roleTitle: 'Roster: Service Director', personIds: [20, 30] }),
        );

        expect(res.success).toBe(false);
        expect(res.error).toMatch(/nothing was sent/);
        expect(mockRockPut).not.toHaveBeenCalled();
      },
    );

    it('adds several people approved as one list', async () => {
      groupReads();
      occupantsRead([10]);
      jest.mocked(rockGet).mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any);
      occupantsRead([20, 30]);
      mockRockPut.mockResolvedValue({} as any);

      const res = await asCaller({ writes: true, change: approval(20, 30) }, () =>
        rockSyncRosterRole({ channelName: FUTURE, roleTitle: 'Roster: Service Director', personIds: [20, 30] }),
      );

      expect(res.success).toBe(true);
      expect(mockRockPut.mock.calls.map(([path, body]) => [path, (body as any).personId ?? (body as any).attendanceId])).toEqual([
        ['/Attendances/ScheduledPersonRemove', 10],
        ['/Attendances/ScheduledPersonAddConfirmed', 20],
        ['/Attendances/ScheduledPersonAddConfirmed', 30],
      ]);
    });

    it('removes nothing for a caller in the read lane', async () => {
      groupReads();
      occupantsRead([10, 20]);
      jest.mocked(rockGet).mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any);

      const res = await asCaller({}, () =>
        rockSyncRosterRole({ channelName: FUTURE, roleTitle: 'Roster: Service Director', change: { op: 'remove', personId: 20 } }),
      );

      expect(res).toMatchObject({ success: false, error: 'Rock writes are not available on this path.' });
      expect(mockRockPut).not.toHaveBeenCalled();
    });

    it('removes for a caller in the write lane with no approved list, since nothing is sent', async () => {
      groupReads();
      occupantsRead([10, 20]);
      jest.mocked(rockGet).mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any);
      occupantsRead([10]);
      mockRockPut.mockResolvedValue({} as any);

      const res = await asCaller({ writes: true }, () =>
        rockSyncRosterRole({ channelName: FUTURE, roleTitle: 'Roster: Service Director', change: { op: 'remove', personId: 20 } }),
      );

      expect(res.success).toBe(true);
      expect(mockRockPut.mock.calls).toEqual([['/Attendances/ScheduledPersonRemove', { attendanceId: 20 }]]);
    });

    it('refuses a read-lane caller before asking for the roster lock', async () => {
      groupReads();

      const res = await asCaller({}, () =>
        rockSyncRosterRole({ channelName: FUTURE, roleTitle: 'Roster: Service Director', change: { op: 'remove', personId: 20 } }),
      );

      expect(res).toEqual({ success: false, people: [], error: 'Rock writes are not available on this path.', ownMessage: 'refused' });
      expect(mockClaimLease).not.toHaveBeenCalled();
      expect(mockRockPut).not.toHaveBeenCalled();

      groupReads();
      const fullRes = await asCaller({}, () =>
        rockSyncRosterRole({ channelName: FUTURE, roleTitle: 'Roster: Service Director', personIds: [20] }),
      );
      expect(fullRes).toEqual({ success: false, people: [], error: 'Rock writes are not available on this path.', ownMessage: 'refused' });
      expect(mockClaimLease).not.toHaveBeenCalled();
      expect(mockRockPut).not.toHaveBeenCalled();
    });

    const lockRequests = (release?: jest.Mock) =>
      [
        ...(
          [
            ['GET', mockRockGet],
            ['POST', jest.mocked(rockPost)],
            ['PUT', mockRockPut],
            ['LOCK', mockClaimLease],
          ] as const
        ).flatMap(([verb, mock]) =>
          mock.mock.calls.map((call, i) => ({
            at: mock.mock.invocationCallOrder[i],
            line: `${verb} ${call[0]}`,
          })),
        ),
        ...(release ? release.mock.calls.map((_call, i) => ({ at: release.mock.invocationCallOrder[i], line: 'UNLOCK' })) : []),
      ]
        .sort((a, b) => a.at - b.at)
        .map((entry) => entry.line);

    const EXPECTED_ADD_REQUESTS = [
      'GET /GroupLocations',
      'GET /GroupLocations',
      'GET /GroupLocations',
      'GET /GroupLocations',
      'GET /GroupLocations',
      'LOCK roster:19100:2099-12-27',
      'GET /AttendanceOccurrences',
      'GET /Attendances',
      'GET /PersonAlias',
      'GET /People',
      'GET /AttendanceOccurrences',
      'GET /GroupMembers',
      'GET /People',
      'PUT /Attendances/ScheduledPersonAddConfirmed',
      'GET /AttendanceOccurrences',
      'GET /Attendances',
      'GET /PersonAlias',
      'GET /People',
    ];

    it('adds with a free lock and releases it with the exact request sequence', async () => {
      const release = jest.fn(async () => undefined);
      mockClaimLease.mockResolvedValue({ status: 'held', lease: { renew: jest.fn(async () => 'ok' as const), release } });

      const res = await addPerson20();

      expect(res.success).toBe(true);
      expect(mockClaimLease).toHaveBeenCalledWith('roster:19100:2099-12-27');
      expect(release).toHaveBeenCalledTimes(1);
      expect(lockRequests(release)).toEqual([...EXPECTED_ADD_REQUESTS, 'UNLOCK']);
    });

    it('writes nothing when the lock stays busy', async () => {
      jest.useFakeTimers();
      try {
        mockClaimLease.mockResolvedValue({ status: 'busy' });

        let settled = false;
        const pending = addPerson20().finally(() => {
          settled = true;
        });
        await jest.advanceTimersByTimeAsync(WRITE_LOCK_WAIT_MS - 100);
        expect(settled).toBe(false);
        expect(mockClaimLease.mock.calls.length).toBeGreaterThan(1);
        await jest.advanceTimersByTimeAsync(200);
        const res = await pending;

        expect(res).toEqual({ success: false, people: [], error: WRITE_LOCK_BUSY_MESSAGE, ownMessage: 'busy' });
        expect(res.error).not.toMatch(/Rock rejected|may have been saved/);
        expect(mockClaimLease).toHaveBeenCalledWith('roster:19100:2099-12-27');
        expect(mockRockGet).not.toHaveBeenCalledWith('/AttendanceOccurrences', expect.anything(), expect.anything());
        expect(mockRockPut).not.toHaveBeenCalled();
        expect(rockPost).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('saves on the website with the exact request sequence when Redis is unavailable', async () => {
      mockClaimLease.mockResolvedValue({ status: 'unavailable' });

      const res = await addPerson20();

      expect(res.success).toBe(true);
      expect(mockClaimLease).toHaveBeenCalledWith('roster:19100:2099-12-27');
      expect(lockRequests()).toEqual(EXPECTED_ADD_REQUESTS);
    });

    it('refuses an assistant and writes nothing when Redis is unavailable', async () => {
      mockClaimLease.mockResolvedValue({ status: 'unavailable' });

      const res = await asCaller({ writes: true, change: approval(20) }, addPerson20);

      expect(res).toEqual({ success: false, people: [], error: WRITE_LOCK_UNAVAILABLE_MESSAGE, ownMessage: 'busy' });
      expect(mockClaimLease).toHaveBeenCalledWith('roster:19100:2099-12-27');
      expect(mockRockPut).not.toHaveBeenCalled();
      expect(rockPost).not.toHaveBeenCalled();
    });

    it('removes only that person', async () => {
      groupReads();
      occupantsRead([10, 20, 30]);
      jest.mocked(rockGet).mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any);
      occupantsRead([10, 30]);
      mockRockPut.mockResolvedValue({} as any);

      const res = await rockSyncRosterRole({
        channelName: FUTURE,
        roleTitle: 'Roster: Service Director',
        change: { op: 'remove', personId: 20 },
      });

      expect(res.success).toBe(true);
      expect(mockRockPut.mock.calls).toEqual([['/Attendances/ScheduledPersonRemove', { attendanceId: 20 }]]);
      expect(res.people.map((p) => p.personId)).toEqual([10, 30]);
    });

    it.each<{ op: 'add' | 'remove'; held: number[] }>([
      { op: 'add', held: [10, 20] },
      { op: 'remove', held: [10] },
    ])('writes nothing and says so when the $op is already true in Rock', async ({ op, held }) => {
      groupReads();
      occupantsRead(held);
      jest.mocked(rockGet).mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any);

      const res = await rockSyncRosterRole({
        channelName: FUTURE,
        roleTitle: 'Roster: Service Director',
        change: { op, personId: 20 },
      });

      expect(res).toMatchObject({ success: true, unchanged: true });
      expect(res.people.map((p) => p.personId)).toEqual(held);
      expect(mockRockPut).not.toHaveBeenCalled();
    });

    it('leaves a full-list write as it was: a failed read-back is one refusal, with no second read', async () => {
      groupReads();
      occupantsRead([10]);
      jest.mocked(rockGet).mockResolvedValueOnce([{ Id: 100, LocationId: 475 }] as any);
      jest.mocked(rockGet).mockRejectedValueOnce(new Error('Rock API error: 500'));
      mockRockPut.mockResolvedValue({} as any);

      const res = await rockSyncRosterRole({ channelName: FUTURE, roleTitle: 'Roster: Service Director', personIds: [10, 20] });

      expect(res).toEqual({ success: false, people: [], error: 'Rock rejected the roster change. Nothing was saved.' });
      const afterWrite = mockRockGet.mock.invocationCallOrder.filter((n) => n > mockRockPut.mock.invocationCallOrder[0]);
      expect(afterWrite).toHaveLength(1);
    });

    it('leaves a full-list write as it was: no slot opened is its own failure, with no read after it', async () => {
      groupReads();
      occupantsRead([10]);
      jest.mocked(rockGet).mockResolvedValueOnce([] as any);
      jest.mocked(rockPost).mockResolvedValueOnce(null as any);

      const res = await rockSyncRosterRole({ channelName: FUTURE, roleTitle: 'Roster: Service Director', personIds: [10, 20] });

      expect(res).toEqual({ success: false, people: [], error: 'Rock could not open a schedule slot for this role.' });
      expect(mockRockPut).not.toHaveBeenCalled();
      const [opened] = jest.mocked(rockPost).mock.invocationCallOrder;
      expect(mockRockGet.mock.invocationCallOrder.filter((n) => n > opened)).toEqual([]);
    });

    it('rejects an invalid change before reading or writing Rock', async () => {
      const res = await rockSyncRosterRole({
        channelName: FUTURE,
        roleTitle: 'Roster: Service Director',
        change: { op: 'add', personId: 0 },
      });
      expect(res.success).toBe(false);
      expect(mockRockGet).not.toHaveBeenCalled();
      expect(mockRockPut).not.toHaveBeenCalled();
    });

    it('still applies the same authorization as a full-list write', async () => {
      mockSession.mockResolvedValueOnce(VIEWER);
      const res = await rockSyncRosterRole({
        channelName: FUTURE,
        roleTitle: 'Roster: Service Director',
        change: { op: 'add', personId: 20 },
      });
      expect(res.success).toBe(false);
      expect(mockRockPut).not.toHaveBeenCalled();
    });
  });
});

it('saves against each month/day schedule', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2027-01-02T00:00:00Z'));
  try {
    for (const [time, id] of [['10AM', 1109], ['4PM', 1110]] as const) {
      jest.resetAllMocks();
      clearRosterScheduleMapCache();
      mockSession.mockResolvedValue(EDITOR);
      mockClaimLease.mockResolvedValue({ status: 'held', lease: { renew: jest.fn(async () => 'ok' as const), release: jest.fn(async () => undefined) } });
      mockRockGet.mockImplementation(async (path: string) => path === '/GroupLocations' ? [{ GroupId: 19100, LocationId: 475, Schedules: [{ Id: 1109, Name: 'MNL Metrotent 10AM 01/03' }, { Id: 1110, Name: 'MNL Metrotent 4PM 01/03' }] }] as any : [] as any);
      jest.mocked(rockPost).mockResolvedValue(100 as any);
      mockRockPut.mockResolvedValue({} as any);
      const result = await rockSyncRosterRole({ channelName: `MNL Metrotent 01/03 // January 3, 2027 // ${time}`, roleTitle: 'Roster: Service Director', personIds: [20] });
      expect(result.success).toBe(true);
      expect(jest.mocked(rockPost)).toHaveBeenCalledWith('/AttendanceOccurrences', expect.objectContaining({ ScheduleId: id }));
      expect(mockRockPut).toHaveBeenCalledWith('/Attendances/ScheduledPersonAddConfirmed', expect.objectContaining({ personId: 20 }));
    }
  } finally { jest.useRealTimers(); }
});
