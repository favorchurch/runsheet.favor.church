import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { clearRosterScheduleMapCache } from '@/server-actions/internal/rockRosterQueries';
import { RockHttpError, rockGet, rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import { KEY_ROLE_REFUSAL, KEY_ROLE_TEAM_UNREADABLE, ROLE_UNCONFIRMED } from '@/lib/v3/keyRoles';
import { SIGNED_OUT_MESSAGE, SIGNED_OUT_SAVE_MESSAGE } from '@/lib/signedOut';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { claimLease } from '@/server-actions/v3/services/createLease';
import { WRITE_LOCK_BUSY_MESSAGE, WRITE_LOCK_WAIT_MS, rosterLockKey } from '@/server-actions/internal/writeLock';
import { changeKeyRole } from './changeKeyRole';
import { getKeyRoleTeam } from './getKeyRoleTeam';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  rockPost: jest.fn(),
  rockPut: jest.fn(),
  RockHttpError: class extends Error {
    constructor(public readonly status: number, message: string) {
      super(message);
    }
  },
}));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const mockSession = jest.mocked(getRockSession);
const mockGet = jest.mocked(rockGet);
const mockPut = jest.mocked(rockPut);
const mockPost = jest.mocked(rockPost);

const rockError = (status: number) => new RockHttpError(status, `Rock API error: ${status}`);
/** What fetch throws when Rock has not answered in time. */
const timedOut = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });

const session = (campus: string, role: 'editor' | 'viewer') =>
  ({
    personId: 1,
    contact: { id: 1, fullName: 'Test Editor' },
    rolesMap: { [role]: ['7001'] },
    access: { runsheetCampuses: [campus], ...(role === 'editor' ? { runsheetEditCampuses: [campus] } : {}) },
  }) as any;

const EDITOR = session('MNL', 'editor');
const VIEWER = session('MNL', 'viewer');
const BNE_EDITOR = session('BNE', 'editor');

const MNL_CHANNEL = 10;
const MNL_PAST_CHANNEL = 11;
const BNE_CHANNEL = 12;
const FAMILY_NIGHT_CHANNEL = 13;
const CHANNELS: Record<number, string> = {
  [MNL_CHANNEL]: 'MNL Crowne // December 27, 2099 // 3PM',
  [MNL_PAST_CHANNEL]: 'MNL Crowne // September 27, 2020 // 3PM',
  [BNE_CHANNEL]: 'BNE Brisbane // December 27, 2099 // 9AM',
  [FAMILY_NIGHT_CHANNEL]: 'MNL Family Night // December 27, 2099 // 7PM',
};

const DIRECTOR = 'Roster: Service Director'; // group 19100, location 475
const SECURITY = 'Roster: Security Lead'; // group 19144, location 748
const DIRECTOR_GROUP = 19100;
const OCCURRENCE = 100;

/** Rock's in-memory state, reset for every test. */
let attendances: any[];
let groupMembers: any[];
let people: Record<number, { NickName: string; LastName: string; RecordStatusValueId?: number | null }>;
let failPut: boolean;
let failMemberRead: boolean;
let nextId: number;
/** Occurrences held by other teams in the same location, to prove role reads are scoped by group. */
let otherTeamOccurrences: any[];

function seed() {
  nextId = 900;
  failPut = false;
  failMemberRead = false;
  otherTeamOccurrences = [];
  people = {
    10: { NickName: 'Old', LastName: 'Director', RecordStatusValueId: 3 },
    20: { NickName: 'New', LastName: 'Volunteer', RecordStatusValueId: 3 },
    30: { NickName: 'Zed', LastName: 'Third', RecordStatusValueId: 3 },
    77: { NickName: 'Campus', LastName: 'Stranger', RecordStatusValueId: 3 },
    88: { NickName: 'Inactive', LastName: 'Member', RecordStatusValueId: 5 },
  };
  groupMembers = [
    { Id: 1, GroupId: DIRECTOR_GROUP, PersonId: 30, GroupMemberStatus: 1, IsArchived: false },
    { Id: 2, GroupId: DIRECTOR_GROUP, PersonId: 10, GroupMemberStatus: 1, IsArchived: false },
    { Id: 3, GroupId: DIRECTOR_GROUP, PersonId: 20, GroupMemberStatus: 1, IsArchived: false },
    { Id: 4, GroupId: DIRECTOR_GROUP, PersonId: 88, GroupMemberStatus: 1, IsArchived: false },
    // Another team's member, never offered for the Service Director role.
    { Id: 5, GroupId: 19095, PersonId: 77, GroupMemberStatus: 1, IsArchived: false },
  ];
  // Person 10 holds the Service Director role for the 3PM service.
  attendances = [{ Id: 55, OccurrenceId: OCCURRENCE, RSVP: 1, PersonAliasId: 10 * 500, RequestedToAttend: true }];
}

const ids = (filter: string, property: string) =>
  [...filter.matchAll(new RegExp(`\\b${property} eq (\\d+)`, 'g'))].map((m) => Number(m[1]));

function fakeRockGet(path: string, params?: Record<string, any>): any {
  const filter: string = params?.$filter ?? '';
  const channel = /^\/ContentChannels\/(\d+)$/.exec(path);
  if (channel) {
    const name = CHANNELS[Number(channel[1])];
    return name ? { Id: Number(channel[1]), Name: name, ContentChannelTypeId: 13 } : null;
  }
  switch (path) {
    case '/GroupLocations': {
      const group = ids(filter, 'GroupId')[0];
      const schedules: Record<number, any[]> = {
        19100: [{ Id: 565, Name: 'MNL Crowne 3PM' }],
        19144: [{ Id: 565, Name: 'MNL Crowne 3PM' }],
      };
      const location: Record<number, number> = { 19100: 475, 19144: 748 };
      return schedules[group] ? [{ GroupId: group, LocationId: location[group], Schedules: schedules[group] }] : [];
    }
    case '/AttendanceOccurrences': {
      const locations = ids(filter, 'LocationId');
      const group = ids(filter, 'GroupId')[0];
      return [{ Id: OCCURRENCE, GroupId: DIRECTOR_GROUP, LocationId: 475 }, ...otherTeamOccurrences].filter(
        (o) => locations.includes(o.LocationId) && (group === undefined || group === o.GroupId),
      );
    }
    case '/Attendances': {
      const occurrenceIds = ids(filter, 'OccurrenceId');
      return attendances.filter((a) => occurrenceIds.includes(a.OccurrenceId));
    }
    case '/PersonAlias': {
      const wanted = ids(filter, 'Id');
      return wanted.map((id) => ({ Id: id, PersonId: id / 500 }));
    }
    case '/People': {
      const wanted = ids(filter, 'Id');
      return wanted
        .filter((id) => people[id])
        .filter((id) => !/RecordStatusValueId eq 3/.test(filter) || [3, null, undefined].includes(people[id].RecordStatusValueId))
        .map((id) => ({ Id: id, ...people[id] }));
    }
    case '/GroupMembers': {
      if (failMemberRead) throw rockError(500);
      const group = ids(filter, 'GroupId')[0];
      const afterId = Number(/Id gt (\d+)/.exec(filter)?.[1] ?? 0);
      return groupMembers.filter((m) => m.GroupId === group && m.Id > afterId);
    }
    default:
      throw new Error(`unexpected Rock GET ${path}`);
  }
}

beforeEach(() => {
  jest.resetAllMocks();
  clearRosterScheduleMapCache();
  seed();
  mockSession.mockResolvedValue(EDITOR);
  mockGet.mockImplementation(async (path: string, params?: any) => fakeRockGet(path, params));
  mockPut.mockImplementation(async (path: string, body: any) => {
    if (failPut) throw rockError(500);
    if (path === '/Attendances/ScheduledPersonRemove') {
      const row = attendances.find((a) => a.Id === body.attendanceId);
      Object.assign(row, { RequestedToAttend: false, RSVP: 3 });
    } else if (path === '/Attendances/ScheduledPersonAddConfirmed') {
      attendances.push({
        Id: nextId++,
        OccurrenceId: body.attendanceOccurrenceId,
        RSVP: 1,
        PersonAliasId: body.personId * 500,
        RequestedToAttend: true,
      });
    }
    return {} as any;
  });
  mockPost.mockResolvedValue(OCCURRENCE as any);
});

const rosteredIds = () =>
  attendances.filter((a) => a.RequestedToAttend && a.RSVP !== 0).map((a) => a.PersonAliasId / 500);
const writes = () => mockPut.mock.calls.map(([path, body]) => ({ path, body }));

describe('getKeyRoleTeam', () => {
  it('returns who is on the role and only the members of the role\'s own Rock team', async () => {
    const res = await getKeyRoleTeam({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR });

    expect(res).toEqual({
      status: 'ok',
      roleTitle: DIRECTOR,
      onRole: [{ personId: 10, name: 'Old Director', initials: 'OD', hasPhoto: false }],
      // Sorted by name. Person 77 is in another team and 88 is inactive: neither is listed.
      members: [
        { personId: 20, name: 'New Volunteer', initials: 'NV', hasPhoto: false },
        { personId: 10, name: 'Old Director', initials: 'OD', hasPhoto: false },
        { personId: 30, name: 'Zed Third', initials: 'ZT', hasPhoto: false },
      ],
    });
    expect(mockPut).not.toHaveBeenCalled();
    // The only member read is the role's own group, never a campus or Rock-wide search.
    const memberReads = mockGet.mock.calls.filter(([path]) => path === '/GroupMembers');
    expect(memberReads.length).toBeGreaterThan(0);
    for (const [, params] of memberReads) expect((params as any).$filter).toContain(`GroupId eq ${DIRECTOR_GROUP}`);
    expect(mockGet.mock.calls.some(([path]) => path === '/People/Search')).toBe(false);
  });

  it('lists only people on this role\'s own team even when another team holds the same location', async () => {
    otherTeamOccurrences = [{ Id: 101, GroupId: 19999, LocationId: 475 }];
    attendances.push({ Id: 70, OccurrenceId: 101, RSVP: 1, PersonAliasId: 77 * 500, RequestedToAttend: true });

    const res = await getKeyRoleTeam({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR });

    expect(res).toMatchObject({ status: 'ok', onRole: [{ personId: 10, name: 'Old Director', initials: 'OD', hasPhoto: false }] });
  });

  it('refuses a viewer without reading Rock for the team', async () => {
    mockSession.mockResolvedValue(VIEWER);
    const res = await getKeyRoleTeam({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR });
    expect(res).toMatchObject({ status: 'failed', reason: 'unauthorized' });
    expect(mockGet.mock.calls.some(([path]) => path === '/GroupMembers')).toBe(false);
  });

  it('refuses an editor of another campus as not found', async () => {
    mockSession.mockResolvedValue(BNE_EDITOR);
    const res = await getKeyRoleTeam({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR });
    expect(res).toMatchObject({ status: 'failed', reason: 'not-found' });
    expect(mockGet.mock.calls.some(([path]) => path === '/GroupMembers')).toBe(false);
  });

  it('refuses a signed-out caller with a plain message', async () => {
    mockSession.mockRejectedValue(new Error('FORBIDDEN'));
    const res = await getKeyRoleTeam({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR });
    expect(res).toEqual({ status: 'failed', reason: 'signed-out', error: SIGNED_OUT_MESSAGE, httpStatus: 403 });
  });

  it('reports a campus Rock does not roster, and a role Rock has no slot for, as unlinked', async () => {
    mockSession.mockResolvedValue(session('BNE', 'editor'));
    expect(await getKeyRoleTeam({ channelId: BNE_CHANNEL, roleTitle: DIRECTOR })).toEqual({ status: 'unlinked' });

    mockSession.mockResolvedValue(EDITOR);
    // Group 19144 (Security) carries no Family Night schedule.
    expect(await getKeyRoleTeam({ channelId: FAMILY_NIGHT_CHANNEL, roleTitle: SECURITY })).toEqual({ status: 'unlinked' });
    expect(await getKeyRoleTeam({ channelId: MNL_CHANNEL, roleTitle: 'Roster: Coffee Captain' })).toEqual({
      status: 'unlinked',
    });
  });

  it('fails instead of listing an empty team when Rock cannot be read', async () => {
    failMemberRead = true;
    const res = await getKeyRoleTeam({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR });
    expect(res).toEqual({ status: 'failed', reason: 'rock-error', error: KEY_ROLE_TEAM_UNREADABLE });
  });

  it('rejects malformed input', async () => {
    expect(await getKeyRoleTeam({ channelId: -1, roleTitle: DIRECTOR })).toMatchObject({ reason: 'invalid' });
    expect(await getKeyRoleTeam({ channelId: MNL_CHANNEL, roleTitle: '' })).toMatchObject({ reason: 'invalid' });
  });
});

describe('photo flags of the people on a role', () => {
  it('says who has a photo for those on the role, and keeps it through an add and a remove', async () => {
    mockGet.mockImplementation(async (path: string, params?: any) => {
      const rows = fakeRockGet(path, params);
      return path === '/People' ? (rows as any[]).map((p) => (p.Id === 10 ? { ...p, PhotoId: 4010 } : p)) : rows;
    });
    const old = { personId: 10, name: 'Old Director', initials: 'OD', hasPhoto: true };

    expect(await getKeyRoleTeam({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR })).toMatchObject({ status: 'ok', onRole: [old] });
    const added = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });
    expect(added).toMatchObject({ status: 'saved', people: [old, { personId: 20, hasPhoto: false }] });
    const removed = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'remove', personId: 20 });
    expect(removed).toEqual({ status: 'saved', people: [old] });
  });
});

describe('changeKeyRole', () => {
  it('adds one person to the role and writes nothing else', async () => {
    const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });

    expect(res).toEqual({
      status: 'saved',
      people: [
        { personId: 10, name: 'Old Director', initials: 'OD', hasPhoto: false },
        { personId: 20, name: 'New Volunteer', initials: 'NV', hasPhoto: false },
      ],
    });
    // Person 10 stays on, untouched: one write, the add.
    expect(writes()).toEqual([
      { path: '/Attendances/ScheduledPersonAddConfirmed', body: { personId: 20, attendanceOccurrenceId: OCCURRENCE } },
    ]);
    expect(rosteredIds()).toEqual([10, 20]);
  });

  it('does not unschedule someone another editor added after the role was read', async () => {
    // The first Attendances read is this action's own look at the role. Right after it, a second
    // editor schedules person 30. A write that sent the whole list would drop them.
    let reads = 0;
    mockGet.mockImplementation(async (path: string, params?: any) => {
      const rows = fakeRockGet(path, params);
      if (path === '/Attendances' && ++reads === 1) {
        attendances.push({ Id: 57, OccurrenceId: OCCURRENCE, RSVP: 1, PersonAliasId: 30 * 500, RequestedToAttend: true });
      }
      return rows;
    });

    const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });

    expect(res).toMatchObject({ status: 'saved' });
    expect(writes()).toEqual([
      { path: '/Attendances/ScheduledPersonAddConfirmed', body: { personId: 20, attendanceOccurrenceId: OCCURRENCE } },
    ]);
    expect(rosteredIds().sort()).toEqual([10, 20, 30]);
  });

  it('lists someone who holds two of the slots once', async () => {
    attendances.push({ ...attendances[0], Id: 56 });
    const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });
    expect(res).toMatchObject({ status: 'saved' });
    expect(res.status === 'saved' && res.people.map((p) => p.personId).sort()).toEqual([10, 20]);
  });

  it('removes one person and leaves the others on the role', async () => {
    attendances.push({ Id: 56, OccurrenceId: OCCURRENCE, RSVP: 1, PersonAliasId: 20 * 500, RequestedToAttend: true });

    const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'remove', personId: 10 });

    expect(res).toEqual({ status: 'saved', people: [{ personId: 20, name: 'New Volunteer', initials: 'NV', hasPhoto: false }] });
    expect(writes()).toEqual([{ path: '/Attendances/ScheduledPersonRemove', body: { attendanceId: 55 } }]);
    expect(rosteredIds()).toEqual([20]);
  });

  it('undoes an add with the opposite change', async () => {
    await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });
    const undo = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'remove', personId: 20 });

    expect(undo).toEqual({ status: 'saved', people: [{ personId: 10, name: 'Old Director', initials: 'OD', hasPhoto: false }] });
    expect(rosteredIds()).toEqual([10]);
  });

  it('writes nothing when the change is already true in Rock', async () => {
    const again = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 10 });
    expect(again).toEqual({ status: 'saved', people: [{ personId: 10, name: 'Old Director', initials: 'OD', hasPhoto: false }], unchanged: true });

    const gone = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'remove', personId: 20 });
    expect(gone).toEqual({ status: 'saved', people: [{ personId: 10, name: 'Old Director', initials: 'OD', hasPhoto: false }], unchanged: true });
    expect(mockPut).not.toHaveBeenCalled();
  });

  describe('two editors making the same change', () => {
    /** The second editor's change lands right after this action's own look at the role, before the write reads it again. */
    const otherEditorAfterFirstRead = (change: () => void) => {
      let reads = 0;
      mockGet.mockImplementation(async (path: string, params?: any) => {
        const rows = fakeRockGet(path, params);
        if (path === '/Attendances' && ++reads === 1) change();
        return rows;
      });
    };

    it('says an add was already made when the other editor got there between the two reads', async () => {
      otherEditorAfterFirstRead(() =>
        attendances.push({ Id: 57, OccurrenceId: OCCURRENCE, RSVP: 1, PersonAliasId: 20 * 500, RequestedToAttend: true }),
      );
      const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });
      expect(res).toMatchObject({ status: 'saved', unchanged: true });
      expect(mockPut).not.toHaveBeenCalled();
      expect(rosteredIds()).toEqual([10, 20]);
    });

    it('says a removal was already made when the other editor got there between the two reads', async () => {
      otherEditorAfterFirstRead(() => {
        attendances = attendances.map((a) => ({ ...a, RequestedToAttend: false, RSVP: 3 }));
      });
      const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'remove', personId: 10 });
      expect(res).toEqual({ status: 'saved', people: [], unchanged: true });
      expect(mockPut).not.toHaveBeenCalled();
    });

    it('does not call its own change unchanged', async () => {
      const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });
      expect(res).not.toHaveProperty('unchanged');
    });
  });

  it('refuses to add someone who is not on the role\'s own Rock team', async () => {
    for (const personId of [77, 88]) {
      const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId });
      expect(res).toMatchObject({ status: 'failed', reason: 'not-on-team' });
    }
    expect(mockPut).not.toHaveBeenCalled();
    expect(rosteredIds()).toEqual([10]);
  });

  it('fails closed with one refusal when Rock rejects the write, leaving the role as it was', async () => {
    failPut = true;
    const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });

    expect(res).toEqual({ status: 'failed', reason: 'rock-error', error: KEY_ROLE_REFUSAL });
    expect(KEY_ROLE_REFUSAL).toBe('Rock did not save this. Nothing changed.');
    expect(rosteredIds()).toEqual([10]);
  });

  it('fails closed when Rock\'s read-back does not show the change', async () => {
    // Rock accepts the write but never lists the new person.
    mockPut.mockResolvedValue({} as any);
    const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });
    expect(res).toEqual({ status: 'failed', reason: 'rock-error', error: KEY_ROLE_REFUSAL });
  });

  describe('when a Rock request fails after the change began writing', () => {
    const UNCONFIRMED = { status: 'failed', reason: 'rock-error', error: ROLE_UNCONFIRMED };
    const REFUSED = { status: 'failed', reason: 'rock-error', error: KEY_ROLE_REFUSAL };
    const change = (op: 'add' | 'remove', personId: number) =>
      changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op, personId });

    /** Rock's next `times` roster reads fail once a write was sent. */
    const failReadsAfterWrite = (times: number) => {
      let left = times;
      mockGet.mockImplementation(async (path: string, params?: any) => {
        if (path === '/Attendances' && mockPut.mock.calls.length > 0 && left-- > 0) throw rockError(500);
        return fakeRockGet(path, params);
      });
    };
    /** Rock fails the nth write; `applied` when it made the change and only its answer was lost. */
    const failWrite = (nth: number, applied = false, error: Error = rockError(500)) => {
      const real = mockPut.getMockImplementation()!;
      mockPut.mockImplementation(async (path: string, body: any) => {
        const fails = mockPut.mock.calls.length === nth;
        if (!fails || applied) await real(path, body);
        if (fails) throw error;
        return {} as any;
      });
    };
    const holdTwoSlots = () => attendances.push({ ...attendances[0], Id: 56 });

    it('does not say nothing changed when only one of a person\'s two slots was removed', async () => {
      holdTwoSlots();
      failWrite(2);
      expect(await change('remove', 10)).toEqual(UNCONFIRMED);
      // The first removal stands: nothing is written to put it back.
      expect(writes().map((w) => w.path)).toEqual(Array(2).fill('/Attendances/ScheduledPersonRemove'));
      expect(rosteredIds()).toEqual([10]);
    });

    it('does not say nothing changed when Rock accepts both removals and makes only one', async () => {
      holdTwoSlots();
      const real = mockPut.getMockImplementation()!;
      mockPut.mockImplementation(async (path: string, body: any) => (mockPut.mock.calls.length === 1 ? real(path, body) : ({} as any)));
      expect(await change('remove', 10)).toEqual(UNCONFIRMED);
      expect(mockPut).toHaveBeenCalledTimes(2);
      expect(rosteredIds()).toEqual([10]);
    });

    it.each([
      ['one slot', () => undefined, [10]],
      ['two slots', holdTwoSlots, [10, 10]],
    ])('is the refusal when the removal of someone on %s fails and Rock shows them as they were', async (_slots, hold, held) => {
      hold();
      failWrite(1);
      expect(await change('remove', 10)).toEqual(REFUSED);
      expect(mockPut).toHaveBeenCalledTimes(1);
      expect(rosteredIds()).toEqual(held);
    });

    it('is saved, but not known to be its own, when Rock shows both slots removed', async () => {
      holdTwoSlots();
      failWrite(2, true);
      expect(await change('remove', 10)).toEqual({ status: 'saved', people: [], unchanged: true });
    });

    describe('with the occurrence already open and Rock showing the role as it was', () => {
      it.each([
        ['a 400', () => rockError(400), REFUSED],
        ['a 500', () => rockError(500), REFUSED],
        // Rock may still be making the change.
        ['a 504', () => rockError(504), UNCONFIRMED],
        ['a timeout', timedOut, UNCONFIRMED],
      ])('answers an add that fails with %s', async (_how, error, expected) => {
        failWrite(1, false, error());
        expect(await change('add', 20)).toEqual(expected);
        expect(mockPost).not.toHaveBeenCalled();
        expect(mockPut).toHaveBeenCalledTimes(1);
        expect(rosteredIds()).toEqual([10]);
      });

      it('could not be confirmed when a removal times out', async () => {
        failWrite(1, false, timedOut());
        expect(await change('remove', 10)).toEqual(UNCONFIRMED);
        expect(mockPut).toHaveBeenCalledTimes(1);
      });
    });

    it('is saved when a timed-out add had reached Rock', async () => {
      failWrite(1, true, timedOut());
      expect(await change('add', 20)).toMatchObject({ status: 'saved', unchanged: true });
    });

    describe('with no occurrence open for the role yet', () => {
      let opened: boolean;
      beforeEach(() => {
        opened = false;
        attendances = [];
        mockGet.mockImplementation(async (path: string, params?: any) =>
          path === '/AttendanceOccurrences' && !opened ? [] : fakeRockGet(path, params),
        );
        mockPost.mockImplementation(async () => {
          opened = true;
          return OCCURRENCE as any;
        });
      });

      it('could not be confirmed when the occurrence is created, the add fails and Rock shows the role as it was', async () => {
        failWrite(1);
        const before = mockGet.mock.calls.length;
        expect(await change('add', 20)).toEqual(UNCONFIRMED);
        expect(mockPost).toHaveBeenCalledTimes(1);
        // Rock was read again after the failed add, not assumed.
        const lastRead = Math.max(...mockGet.mock.invocationCallOrder.slice(before));
        expect(lastRead).toBeGreaterThan(mockPut.mock.invocationCallOrder[0]);
      });

      it('is its own saved change when the occurrence is created and the add is made', async () => {
        expect(await change('add', 20)).toEqual({ status: 'saved', people: [{ personId: 20, name: 'New Volunteer', initials: 'NV', hasPhoto: false }] });
        expect(mockPost.mock.calls).toEqual([
          ['/AttendanceOccurrences', { GroupId: DIRECTOR_GROUP, LocationId: 475, ScheduleId: 565, OccurrenceDate: '2099-12-27T00:00:00' }],
        ]);
        expect(writes()).toEqual([
          { path: '/Attendances/ScheduledPersonAddConfirmed', body: { personId: 20, attendanceOccurrenceId: OCCURRENCE } },
        ]);
      });

      it('could not be confirmed when the occurrence is created and the read-back does not list the person', async () => {
        mockPut.mockResolvedValue({} as any);
        expect(await change('add', 20)).toEqual(UNCONFIRMED);
        expect(mockPut).toHaveBeenCalledTimes(1);
      });

      it.each([
        ['fails', async () => { throw rockError(500); }],
        ['answers with no id', async () => null],
      ])('could not be confirmed when opening the occurrence %s and Rock shows the role as it was', async (_how, answer) => {
        mockPost.mockImplementation(answer as any);
        expect(await change('add', 20)).toEqual(UNCONFIRMED);
        expect(mockPost).toHaveBeenCalledTimes(1);
        expect(mockPut).not.toHaveBeenCalled();
      });

      it('is saved when the add reached Rock and only its answer was lost', async () => {
        failWrite(1, true);
        expect(await change('add', 20)).toEqual({ status: 'saved', people: [{ personId: 20, name: 'New Volunteer', initials: 'NV', hasPhoto: false }], unchanged: true });
      });

      it('is read again when Rock opens no occurrence', async () => {
        // Another editor opened it and added the same person meanwhile.
        mockPost.mockImplementation(async () => {
          opened = true;
          attendances.push({ Id: 57, OccurrenceId: OCCURRENCE, RSVP: 1, PersonAliasId: 20 * 500, RequestedToAttend: true });
          return null as any;
        });
        expect(await change('add', 20)).toMatchObject({ status: 'saved', unchanged: true });
        expect(mockPut).not.toHaveBeenCalled();
      });
    });

    it('is saved with no claim to it when the read-back fails once, then answers', async () => {
      failReadsAfterWrite(1);
      expect(await change('add', 20)).toEqual({
        status: 'saved',
        people: [
          { personId: 10, name: 'Old Director', initials: 'OD', hasPhoto: false },
          { personId: 20, name: 'New Volunteer', initials: 'NV', hasPhoto: false },
        ],
        unchanged: true,
      });
      expect(mockPut).toHaveBeenCalledTimes(1);
    });

    it('could not be confirmed when Rock stays unreadable', async () => {
      failReadsAfterWrite(Infinity);
      expect(await change('add', 20)).toEqual(UNCONFIRMED);
      expect(mockPut).toHaveBeenCalledTimes(1);
      // The read-back and one more read, then the editor gets an answer.
      const [written] = mockPut.mock.invocationCallOrder;
      const reads = mockGet.mock.calls.filter(([path], i) => path === '/Attendances' && mockGet.mock.invocationCallOrder[i] > written);
      expect(reads).toHaveLength(2);
    });
  });

  it('fails closed when Rock cannot be read before the write', async () => {
    mockGet.mockImplementation(async (path: string, params?: any) => {
      if (path === '/Attendances') throw rockError(500);
      return fakeRockGet(path, params);
    });
    const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });
    expect(res).toEqual({ status: 'failed', reason: 'rock-error', error: KEY_ROLE_REFUSAL });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('refuses a caller who may not write before any Rock read, even when the person already holds the role', async () => {
    const res = await runAsCaller({ personId: 1, personIds: [1] } as CallerSession, () =>
      changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 10 }),
    );

    expect(res).toEqual({ status: 'failed', reason: 'unauthorized', error: 'Rock writes are not available on this path.' });
    expect(mockGet.mock.calls.filter(([path]) => !String(path).startsWith('/ContentChannels/'))).toEqual([]);
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('passes on the refusal for a send, unchanged, as unauthorized, with nothing written', async () => {
    // No occurrence is open for the role yet, so the add would have to open one.
    mockGet.mockImplementation(async (path: string, params?: any) => (path === '/AttendanceOccurrences' ? [] : fakeRockGet(path, params)));
    const res = await runAsCaller({ personId: 1, personIds: [1] } as CallerSession, () =>
      changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 }),
      { writes: true },
    );

    expect(res).toEqual({
      status: 'failed',
      reason: 'unauthorized',
      error: 'The approved change does not name exactly who this would message, so nothing was sent.',
    });
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
    expect(rosteredIds()).toEqual([10]);
  });

  it('says the roster is being changed by someone else, not that Rock did not save, and writes nothing', async () => {
    jest.useFakeTimers();
    const held = await claimLease(rosterLockKey(DIRECTOR_GROUP, '2099-12-27'));
    try {
      const pending = changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });
      await jest.advanceTimersByTimeAsync(WRITE_LOCK_WAIT_MS + 1000);
      const res = await pending;

      expect(res).toEqual({ status: 'failed', reason: 'rock-error', error: WRITE_LOCK_BUSY_MESSAGE });
      expect(mockPut).not.toHaveBeenCalled();
      expect(mockPost).not.toHaveBeenCalled();
      expect(rosteredIds()).toEqual([10]);
    } finally {
      if (held.status === 'held') await held.lease.release();
      jest.useRealTimers();
    }
  });

  it('refuses a viewer before any Rock read or write', async () => {
    mockSession.mockResolvedValue(VIEWER);
    const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });

    expect(res).toMatchObject({ status: 'failed', reason: 'unauthorized' });
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockGet.mock.calls.some(([path]) => path === '/GroupLocations')).toBe(false);
  });

  it('refuses an editor of another campus as not found', async () => {
    mockSession.mockResolvedValue(BNE_EDITOR);
    const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });

    expect(res).toMatchObject({ status: 'failed', reason: 'not-found' });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('refuses a signed-out caller with a 403 and writes nothing', async () => {
    mockSession.mockRejectedValue(new Error('FORBIDDEN'));
    const res = await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });

    expect(res).toEqual({ status: 'failed', reason: 'signed-out', error: SIGNED_OUT_SAVE_MESSAGE, httpStatus: 403 });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('refuses a service whose date has passed without reading Rock', async () => {
    const res = await changeKeyRole({ channelId: MNL_PAST_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });

    expect(res).toMatchObject({ status: 'failed', reason: 'past' });
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockGet.mock.calls.some(([path]) => path === '/GroupLocations')).toBe(false);
  });

  it('reports a campus not linked to Rock as unlinked and writes nothing to Rock', async () => {
    mockSession.mockResolvedValue(BNE_EDITOR);
    const res = await changeKeyRole({ channelId: BNE_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 });

    expect(res).toEqual({ status: 'unlinked' });
    expect(mockPut).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('reports a role Rock has no slot for on this service as unlinked', async () => {
    const res = await changeKeyRole({ channelId: FAMILY_NIGHT_CHANNEL, roleTitle: SECURITY, op: 'add', personId: 20 });
    expect(res).toEqual({ status: 'unlinked' });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('rejects malformed input before the gate', async () => {
    const bad = { channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 } as const;
    expect(await changeKeyRole({ ...bad, personId: 0 })).toMatchObject({ reason: 'invalid' });
    expect(await changeKeyRole({ ...bad, op: 'swap' as any })).toMatchObject({ reason: 'invalid' });
    expect(await changeKeyRole({ ...bad, channelId: 1.5 })).toMatchObject({ reason: 'invalid' });
    expect(mockSession).not.toHaveBeenCalled();
  });
});

it('saves against each month/day schedule', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2027-01-02T00:00:00Z'));
  try {
    for (const [time, id] of [['10AM', 1109], ['4PM', 1110]] as const) {
      clearRosterScheduleMapCache();
      let opened = false;
      attendances = [];
      mockGet.mockImplementation(async (path: string, params?: any) => {
        if (path === `/ContentChannels/${MNL_CHANNEL}`) return { Id: MNL_CHANNEL, Name: `MNL Metrotent 01/03 // January 3, 2027 // ${time}`, ContentChannelTypeId: 13 } as any;
        if (path === '/GroupLocations') return [{ GroupId: 19100, LocationId: 475, Schedules: [{ Id: 1109, Name: 'MNL Metrotent 10AM 01/03' }, { Id: 1110, Name: 'MNL Metrotent 4PM 01/03' }] }] as any;
        if (path === '/AttendanceOccurrences' && !opened) return [] as any;
        return fakeRockGet(path, params);
      });
      mockPost.mockImplementation(async () => { opened = true; return OCCURRENCE as any; });
      expect(await changeKeyRole({ channelId: MNL_CHANNEL, roleTitle: DIRECTOR, op: 'add', personId: 20 })).toMatchObject({ status: 'saved' });
      expect(mockPost).toHaveBeenLastCalledWith('/AttendanceOccurrences', expect.objectContaining({ ScheduleId: id }));
    }
  } finally { jest.useRealTimers(); }
});
