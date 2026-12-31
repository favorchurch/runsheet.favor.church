import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { ALL_CAMPUSES } from '@/lib/runsheetCampus';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fakeRock, type FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { ANA, BEN, CARA, DEV, GUS, ME, aliasOf, attendance, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { getLeaderScope, getLeaderTeamGrid, searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { GUEST_LIMIT, MEMBER_LIMIT } from '@/server-actions/v3/roster/leader/read/picker';
import type { PickerCandidate, PickerResult } from '@/lib/v3/roster/leader/leaderTypes';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  RockHttpError: class RockHttpError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  },
}));

const mockSession = jest.mocked(getRockSession);
const mockGet = jest.mocked(rockGet);

let db: FakeDb;
let rock: ReturnType<typeof fakeRock>;

type FaultWhen = NonNullable<Parameters<typeof fakeRock>[1]>['faultWhen'];

function installRock(faults: Record<string, number> = {}, faultWhen: FaultWhen = []) {
  rock = fakeRock(db, { faults, faultWhen });
  mockGet.mockImplementation(rock.get as any);
}

beforeEach(() => {
  clearLeaderRefusedLookupsForTests();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = leaderWorld();
  installRock();
  mockSession.mockResolvedValue(leaderSession(ME));
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** Audio Lead at the Dec 6 11:30 service unless the test says otherwise. */
const TARGET = { groupId: 5001, locationId: 1001, scheduleId: 557, date: '2026-12-06' };

async function pick(input: Partial<typeof TARGET> & { query?: string } = {}): Promise<PickerResult> {
  const result = await searchLeaderPicker({ ...TARGET, ...input });
  if (!result.ok) throw new Error(`expected candidates, got ${JSON.stringify(result)}`);
  return result.data;
}

/** ME, also as a runsheet editor of every campus. */
const globalEditor = () =>
  mockSession.mockResolvedValue(leaderSession(ME, { rolesMap: { editor: ['7001'] }, access: { campusIds: [1], runsheetCampuses: [ALL_CAMPUSES], runsheetEditCampuses: [ALL_CAMPUSES] } }));

const named = (r: PickerResult, name: string): PickerCandidate => {
  const found = r.candidates.find((c) => c.name === name);
  if (!found) throw new Error(`${name} is not in ${r.candidates.map((c) => c.name).join(', ')}`);
  return found;
};

describe('picker: who is offered', () => {
  it('lists the team members first, in name order, with no guests for an empty search', async () => {
    const r = await pick();
    expect(r.candidates.map((c) => [c.name, c.source])).toEqual([
      ['Ana Reyes', 'team-member'],
      ['Ben Cruz', 'team-member'],
      ['Cara Diaz', 'team-member'],
      ['Rico Leader', 'team-member'],
    ]);
    // An archived member is not on the team.
    expect(r.candidates.map((c) => c.name)).not.toContain('Dev Eze');
  });

  it('puts matching team members ahead of guests', async () => {
    globalEditor();
    const r = await pick({ query: 'rey' });
    expect(r.candidates.map((c) => [c.name, c.source])).toEqual([
      ['Ana Reyes', 'team-member'],
      ['Greta Reyes', 'guest'],
    ]);
    expect(named(r, 'Greta Reyes').campus).toBe('SEL');
  });

  it('finds a person by their legal first name, nickname or last name, and shows the nickname', async () => {
    for (const query of ['robert', 'bobby', 'lim', 'robert lim']) {
      expect((await pick({ query })).candidates.map((c) => [c.name, c.source])).toEqual([['Bobby Lim', 'guest']]);
    }
    db.GroupMembers.push({ Id: 8100, GroupId: 5001, PersonId: 206, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
    expect((await pick({ query: 'robert' })).candidates.map((c) => [c.name, c.source])).toEqual([['Bobby Lim', 'team-member']]);
  });

  it('does not list a team member a second time as a guest', async () => {
    const r = await pick({ query: 'ana' });
    expect(r.candidates.filter((c) => c.name === 'Ana Reyes')).toHaveLength(1);
  });

  it('leaves out inactive and deceased people', async () => {
    const r = await pick({ query: 'guest' });
    expect(r.candidates.map((c) => [c.name, c.source, c.campus])).toEqual([['Gus Guest', 'guest', 'BNE']]);
  });

  it('matches every word of a multi-word search', async () => {
    globalEditor();
    expect((await pick({ query: 'greta rey' })).candidates.map((c) => c.name)).toEqual(['Greta Reyes']);
    expect((await pick({ query: 'greta cruz' })).candidates).toEqual([]);
  });

  it('does not search Rock for guests until the search has two characters', async () => {
    const r = await pick({ query: 'g' });
    expect(r.candidates.every((c) => c.source === 'team-member')).toBe(true);
    expect(rock.callsTo('/People').every((c) => !String(c.params.$filter).includes('substringof'))).toBe(true);
  });

  it('escapes a quote in the search so it cannot change the Rock query', async () => {
    const r = await pick({ query: "o'brien" });
    expect(r.candidates).toEqual([]);
    const guestCall = rock.callsTo('/People').find((c) => String(c.params.$filter).includes('substringof'));
    expect(guestCall?.params.$filter).toContain("o''brien");
  });

  it('lists at most MEMBER_LIMIT members and GUEST_LIMIT guests and says when it cut the list', async () => {
    for (let i = 0; i < MEMBER_LIMIT + 5; i++) {
      const personId = 3000 + i;
      db.People.push({ Id: personId, NickName: `Mem${String(i).padStart(3, '0')}`, FirstName: 'Mem', LastName: 'Bers', PrimaryCampusId: 1, RecordStatusValueId: 3, IsDeceased: false });
      db.PersonAlias.push({ Id: aliasOf(personId), PersonId: personId });
      db.GroupMembers.push({ Id: 7000 + i, GroupId: 5001, PersonId: personId, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
    }
    const members = await pick();
    expect(members.candidates).toHaveLength(MEMBER_LIMIT);
    expect(members.truncated).toBe(true);

    for (let i = 0; i < GUEST_LIMIT + 3; i++) {
      const personId = 4000 + i;
      db.People.push({ Id: personId, NickName: `Zed${i}`, FirstName: 'Zed', LastName: 'Guestly', PrimaryCampusId: 1, RecordStatusValueId: 3, IsDeceased: false });
      db.PersonAlias.push({ Id: aliasOf(personId), PersonId: personId });
    }
    const guests = await pick({ query: 'zed' });
    expect(guests.candidates).toHaveLength(GUEST_LIMIT);
    expect(guests.truncated).toBe(true);
  });

  it('is not truncated when everything fits', async () => {
    expect((await pick()).truncated).toBe(false);
  });
});

describe('picker: whose people a guest search finds (issue 491)', () => {
  const add = (personId: number, NickName: string, PrimaryCampusId: number | null) => {
    db.People.push({ Id: personId, NickName, FirstName: NickName, LastName: 'Testcampus', PrimaryCampusId, RecordStatusValueId: 3, IsDeceased: false });
    db.PersonAlias.push({ Id: aliasOf(personId), PersonId: personId });
  };
  beforeEach(() => {
    add(7001, 'Manila', 1);
    add(7002, 'Brisbane', 2);
    add(7003, 'Seoul', 3);
    add(7004, 'Nowhere', null);
  });
  const leadOnly = (...groupIds: number[]) => {
    db.GroupMembers = db.GroupMembers.filter((m) => m.PersonId !== ME || groupIds.includes(m.GroupId));
  };
  const found = async (input: Parameters<typeof pick>[0] = {}) =>
    (await pick({ query: 'testcampus', ...input })).candidates.map((c) => c.name.split(' ')[0]).sort();
  const guestFilters = () => rock.callsTo('/People').map((c) => String(c.params.$filter)).filter((f) => f.includes('substringof'));

  it('finds only people of the one campus a leader has teams in, and asks Rock for no others', async () => {
    leadOnly(5001);
    expect(await found()).toEqual(['Manila']);
    expect(guestFilters()).toHaveLength(1);
    expect(guestFilters()[0]).toContain('(PrimaryCampusId eq 1)');
  });

  it('finds people of both campuses for a leader with teams in two', async () => {
    expect(await found()).toEqual(['Brisbane', 'Manila']);
    expect(guestFilters()[0]).toContain('(PrimaryCampusId eq 1 or PrimaryCampusId eq 2)');
  });

  it('finds everyone for a Global editor, people with no campus included', async () => {
    globalEditor();
    expect(await found()).toEqual(['Brisbane', 'Manila', 'Nowhere', 'Seoul']);
  });

  it('does not widen for someone who sees every campus but edits one', async () => {
    leadOnly(5001);
    mockSession.mockResolvedValue(
      leaderSession(ME, { rolesMap: { editor: ['7001'] }, access: { campusIds: [1], runsheetCampuses: [ALL_CAMPUSES], runsheetEditCampuses: ['MNL'] } }),
    );
    expect(await found()).toEqual(['Manila']);
  });

  it('finds no guests, and does not ask Rock, when no campus resolves', async () => {
    leadOnly(5004);
    db.Groups.find((g) => g.Id === 5004)!.ParentGroupId = null;
    expect(await found({ groupId: 5004, locationId: 1004 })).toEqual([]);
    expect(guestFilters()).toEqual([]);
  });

  it('drops a person of another campus even when Rock ignores the campus condition', async () => {
    leadOnly(5001);
    mockGet.mockImplementation((async (path: string, params: any, noCache?: boolean) =>
      rock.get(path, { ...params, $filter: String(params?.$filter ?? '').replace(/ and \(PrimaryCampusId[^)]*\)/, '') || undefined }, noCache)) as any);
    expect(await found()).toEqual(['Manila']);
  });

  it("keeps the team's own members of any campus, or none, and those already on the grid", async () => {
    leadOnly(5001);
    for (const PersonId of [7003, 7004]) {
      db.GroupMembers.push({ Id: 9500 + PersonId, GroupId: 5001, PersonId, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
    }
    const r = await pick({ query: 'testcampus' });
    expect(r.candidates.map((c) => [c.name, c.source])).toEqual([
      ['Nowhere Testcampus', 'team-member'],
      ['Seoul Testcampus', 'team-member'],
      ['Manila Testcampus', 'guest'],
    ]);
    // Gus of Brisbane is already in a cell; the grid read has no campus condition.
    db.Attendances.push(attendance(9002, GUS, 'confirmed'));
    const grid = await getLeaderTeamGrid({ groupId: 5001, from: '2026-12-06', to: '2026-12-06' });
    expect(JSON.stringify(grid)).toContain('Gus Guest');
  });
});

describe('picker: what is read about a person', () => {
  it('returns name and campus only, never contact data', async () => {
    const r = await pick({ query: 'guest' });
    expect(Object.keys(r.candidates[0]).sort()).toEqual(['blackout', 'campus', 'conflicts', 'hasPhoto', 'initials', 'name', 'personId', 'roles', 'source', 'unassignable', 'unassignableReason']);
    const text = JSON.stringify(r);
    expect(text).not.toContain('example.test');
    expect(text).not.toContain('5550100');
  });

  it('never asks Rock for contact fields', async () => {
    await pick({ query: 'guest' });
    // Team members also say whether they have a photo. A search for guests never asks.
    const selects = (search: boolean) =>
      new Set(rock.callsTo('/People').filter((c) => String(c.params.$filter).includes('substringof') === search).map((c) => String(c.params.$select)));
    expect(selects(true)).toEqual(new Set(['Id,NickName,FirstName,LastName,PrimaryCampusId']));
    expect(selects(false)).toEqual(new Set(['Id,NickName,FirstName,LastName,PrimaryCampusId,PhotoId']));
    expect(rock.calls.map((c) => String(c.params.$select || '')).join(',')).not.toMatch(/Email|Phone|Address|Birth/i);
  });
});

describe('picker: blackouts', () => {
  it('marks a person with a blackout on the date unassignable and gives the reason', async () => {
    const ben = named(await pick(), 'Ben Cruz');
    expect(ben).toMatchObject({ blackout: { reason: 'Out of town' }, unassignable: true, unassignableReason: 'blackout' });
  });

  it('offers the person once the blackout has ended', async () => {
    const ben = named(await pick({ scheduleId: 557, date: '2026-12-20' }), 'Ben Cruz');
    expect(ben).toMatchObject({ blackout: null, unassignable: false, unassignableReason: null });
  });

  it('applies a blackout that Rock limited to another group to nobody on this team', async () => {
    expect(named(await pick(), 'Cara Diaz')).toMatchObject({ blackout: null, unassignable: false });
  });

  it('applies a blackout to a guest as well', async () => {
    db.PersonScheduleExclusions.push({ Id: 9, PersonAliasId: aliasOf(GUS), StartDate: '2026-12-06T00:00:00', EndDate: '2026-12-06T00:00:00', Title: '', GroupId: null });
    expect(named(await pick({ query: 'gus' }), 'Gus Guest')).toMatchObject({ blackout: { reason: 'Unavailable' }, unassignable: true });
  });

  it('applies a blackout recorded against any of the person\'s aliases', async () => {
    db.PersonAlias.push({ Id: 9999, PersonId: CARA });
    db.PersonScheduleExclusions.push({ Id: 10, PersonAliasId: 9999, StartDate: '2026-12-06T00:00:00', EndDate: '2026-12-06T00:00:00', Title: 'Retreat', GroupId: null });
    expect(named(await pick(), 'Cara Diaz').blackout).toEqual({ reason: 'Retreat' });
  });
});

describe('picker: conflicts', () => {
  it('shows an assignment on another team at the same service as a conflict, not a block', async () => {
    const ana = named(await pick({ locationId: 1002 }), 'Ana Reyes');
    expect(ana.unassignable).toBe(false);
    expect(ana.conflicts).toEqual([
      expect.objectContaining({ sameService: true, sameTeam: true, team: 'MNL Audio', role: 'Audio Lead', service: 'MNL Crowne 11:30AM', status: 'confirmed', startTime: '11:30', endTime: '13:30', campus: 'MNL', date: '2026-12-06' }),
      expect.objectContaining({ sameService: true, sameTeam: false, team: 'MNL Lights', role: 'Lighting Op', status: 'confirmed' }),
    ]);
  });

  it('shows a different service whose clock overlaps as a conflict', async () => {
    const dev = named(await pick({ query: 'dev' }), 'Dev Eze');
    expect(dev.source).toBe('guest');
    expect(dev.conflicts).toEqual([expect.objectContaining({ sameService: false, sameTeam: true, service: 'MNL Overflow 11:30AM', role: 'FOH Engineer' })]);
  });

  it('does not treat a service later in the day as a conflict', async () => {
    const ana = named(await pick({ scheduleId: 559, locationId: 1001 }), 'Ana Reyes');
    expect(ana.conflicts).toEqual([]);
  });

  it('does not treat a declined or removed assignment as a conflict', async () => {
    const cara = named(await pick({ locationId: 1002 }), 'Cara Diaz');
    expect(cara.conflicts).toEqual([]);
    expect(cara.unassignable).toBe(false);
  });

  it('reports someone already in this position at this service as unassignable, not as a conflict', async () => {
    const ana = named(await pick(), 'Ana Reyes');
    expect(ana).toMatchObject({ unassignable: true, unassignableReason: 'already-assigned' });
    expect(ana.conflicts.some((c) => c.role === 'Audio Lead' && c.sameTeam)).toBe(false);
  });

  it('a pending request in the position also counts as already assigned, whoever the person is', async () => {
    db.Attendances.push({ Id: 9950, OccurrenceId: 9001, PersonAliasId: aliasOf(DEV), RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false, StartDateTime: '2026-12-06T00:00:00' });
    expect(named(await pick({ query: 'dev' }), 'Dev Eze')).toMatchObject({ source: 'guest', unassignable: true, unassignableReason: 'already-assigned' });
  });

  it('a blackout outranks an assignment as the reason a person cannot be assigned', async () => {
    expect(named(await pick(), 'Ben Cruz').unassignableReason).toBe('blackout');
  });

  it('ignores an assignment on a date Rock excludes', async () => {
    // Ana holds a confirmed row on the excluded Dec 13 11:30 service; Dec 13 11:30 is also the Overflow service.
    const ana = named(await pick({ scheduleId: 560, locationId: 1002, date: '2026-12-13' }), 'Ana Reyes');
    expect(ana.conflicts).toEqual([]);
    expect(ana.unassignable).toBe(false);
  });

  it('ignores an assignment on a schedule that is switched off', async () => {
    // 5:30PM is off; give it a clock that overlaps the 3PM service and check Ben is not warned.
    db.Schedules.find((s) => s.Id === 558)!.iCalendarContent = db.Schedules.find((s) => s.Id === 559)!.iCalendarContent.replace('EXDATE:20261220/P1D\r\n', '');
    const ben = named(await pick({ scheduleId: 559, date: '2026-12-06', locationId: 1002 }), 'Ben Cruz');
    expect(ben.conflicts.map((c) => c.service)).not.toContain('MNL Crowne 5:30PM');
  });

  it('compares services across campus time zones', async () => {
    // Gus is on BNE 9AM Brisbane (07:00 Manila). Move it to 13:00 Brisbane, which is 11:00 Manila and overlaps 11:30.
    db.Schedules.find((s) => s.Id === 600)!.iCalendarContent = db.Schedules.find((s) => s.Id === 600)!.iCalendarContent.replace('T090000', 'T130000').replace('T103000', 'T143000');
    const gus = named(await pick({ query: 'gus' }), 'Gus Guest');
    expect(gus.conflicts).toEqual([expect.objectContaining({ sameService: false, sameTeam: false, team: 'BNE Audio', campus: 'BNE', startTime: '13:00' })]);
  });

  it('lists same-service conflicts first', async () => {
    const ana = named(await pick({ locationId: 1002 }), 'Ana Reyes');
    expect(ana.conflicts.map((c) => c.sameService)).toEqual([true, true]);
  });
});

describe('picker: authority and input', () => {
  it('answers not-found for a team the person does not lead', async () => {
    expect(await searchLeaderPicker({ ...TARGET, groupId: 5003, locationId: 1005 })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(rock.callsTo('/People')).toHaveLength(0);
    expect(rock.callsTo('/PersonScheduleExclusions')).toHaveLength(0);
  });

  it('answers not-found for a runsheet editor who leads nothing', async () => {
    mockSession.mockResolvedValue(leaderSession(300, { rolesMap: { editor: ['2'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] } }));
    expect(await searchLeaderPicker({ ...TARGET, query: 'a' })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(rock.callsTo('/People')).toHaveLength(0);
  });

  it.each([
    ['a position that is not the team\'s', { locationId: 1005 }],
    ['a position that does not exist', { locationId: 424242 }],
    ['a position not wired to the service', { locationId: 1001, scheduleId: 560 }],
    ['a service the team does not run', { scheduleId: 600 }],
    ['a switched-off service', { scheduleId: 558 }],
    ['an excluded date', { scheduleId: 557, date: '2026-12-13' }],
    ['an excluded date on the other service', { scheduleId: 559, date: '2026-12-20' }],
    ['a day the service does not run', { date: '2026-12-07' }],
  ])('answers not-found for %s without reading anyone', async (_label, change) => {
    expect(await searchLeaderPicker({ ...TARGET, ...change })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(rock.callsTo('/People')).toHaveLength(0);
    expect(rock.callsTo('/PersonScheduleExclusions')).toHaveLength(0);
  });

  it.each([
    [{ ...TARGET, date: '2026-13-01' }],
    [{ ...TARGET, date: 'next sunday' }],
    [{ ...TARGET, locationId: 0 }],
    [{ ...TARGET, query: 'x'.repeat(201) }],
    [{ ...TARGET, personId: 1 }],
    [{ groupId: 5001 }],
  ])('rejects the unreadable request %j before reading anything', async (input) => {
    expect(await searchLeaderPicker(input as any)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(rock.calls).toHaveLength(0);
  });
});

describe('picker: Rock refusals', () => {
  it.each(['/PersonScheduleExclusions', '/People', '/GroupMembers', '/PersonAlias', '/Attendances', '/AttendanceOccurrences'])(
    'a refused %s read is a typed refusal naming the call, never an empty or all-available list',
    async (path) => {
      installRock({ [path]: 401 });
      const result = await searchLeaderPicker({ ...TARGET, query: 'guest' });
      expect(result).toMatchObject({ ok: false, kind: 'refused', call: `GET ${path}`, status: 401 });
      expect(result).not.toHaveProperty('data');
    },
  );

  it('keeps the role-name lookup on a conflict failing soft', async () => {
    installRock({ '/Locations': 403 });
    const r = await pick({ locationId: 1002 });
    expect(named(r, 'Ana Reyes').conflicts.map((c) => c.role)).toEqual(['', '']);
    expect(r.degraded).toContainEqual({ call: 'GET /Locations', status: 403 });
  });

  it('reads blackouts, attendance and schedules fresh', async () => {
    await pick({ locationId: 1002 });
    for (const path of ['/PersonScheduleExclusions', '/Attendances', '/AttendanceOccurrences', '/Schedules', '/PersonAlias']) {
      expect(rock.callsTo(path).length).toBeGreaterThan(0);
      expect(rock.callsTo(path).every((c) => c.noCache)).toBe(true);
    }
  });

  it('describes the position and service it was asked about', async () => {
    const r = await pick({ locationId: 1002 });
    expect(r.position).toEqual({ locationId: 1002, name: 'FOH Engineer' });
    expect(r.occurrence).toEqual({ scheduleId: 557, service: 'MNL Crowne 11:30AM', date: '2026-12-06', startTime: '11:30', endTime: '13:30', timeZone: 'Asia/Manila' });
  });
});

describe('picker: a refusal inside one read is never swallowed', () => {
  const refusedAt = (path: string, when: (params: Record<string, any>) => boolean) => installRock({}, [{ path, status: 401, when }]);

  it('refuses when only the guest search is refused, instead of listing members alone', async () => {
    refusedAt('/People', (p) => String(p.$filter).includes('substringof'));
    expect(await searchLeaderPicker({ ...TARGET, query: 'guest' })).toMatchObject({ ok: false, kind: 'refused', call: 'GET /People', status: 401 });
  });

  it('refuses when only the team member list is refused', async () => {
    refusedAt('/GroupMembers', (p) => String(p.$filter).startsWith('GroupId eq 5001'));
    expect(await searchLeaderPicker(TARGET)).toMatchObject({ ok: false, kind: 'refused', call: 'GET /GroupMembers' });
  });

  it('refuses when only the group read behind the conflicts is refused, instead of showing no conflicts', async () => {
    // The scope read asks /Groups for the led teams by id; the conflict read asks for the groups of other assignments.
    let calls = 0;
    refusedAt('/Groups', () => ++calls > 1);
    expect(await searchLeaderPicker({ ...TARGET, locationId: 1002 })).toMatchObject({ ok: false, kind: 'refused', call: 'GET /Groups' });
  });

  it('refuses when only the schedule read behind the conflicts is refused', async () => {
    // loadTeamStructure reads /Schedules first; the conflict read is the second.
    let calls = 0;
    refusedAt('/Schedules', () => ++calls > 1);
    expect(await searchLeaderPicker({ ...TARGET, locationId: 1002 })).toMatchObject({ ok: false, kind: 'refused', call: 'GET /Schedules' });
  });

  it('refuses when only the occurrence read behind the conflicts is refused', async () => {
    refusedAt('/AttendanceOccurrences', () => true);
    expect(await searchLeaderPicker({ ...TARGET, locationId: 1002 })).toMatchObject({ ok: false, kind: 'refused', call: 'GET /AttendanceOccurrences' });
  });
});

describe('picker: conflict details', () => {
  it('lists a same-service conflict ahead of a different-service one, whatever the attendance ids', async () => {
    // Dev is on the Overflow 11:30 service (a different service, low id from the fixture) and now also on 557 elsewhere.
    db.Attendances.push({ Id: 99999, OccurrenceId: 9008, PersonAliasId: aliasOf(DEV), RSVP: 1, RequestedToAttend: true, ScheduledToAttend: true, StartDateTime: '2026-12-06T00:00:00' });
    const dev = named(await pick({ query: 'dev' }), 'Dev Eze');
    expect(dev.conflicts.map((c) => [c.attendanceId === 99999, c.sameService])).toEqual([
      [true, true],
      [false, false],
    ]);
  });

  it('finds an assignment whose check-in moved StartDateTime to another day, by its occurrence date', async () => {
    db.Attendances.find((a) => a.OccurrenceId === 9007)!.StartDateTime = '2026-12-07T01:15:00';
    const dev = named(await pick({ query: 'dev' }), 'Dev Eze');
    expect(dev.conflicts.map((c) => c.service)).toEqual(['MNL Overflow 11:30AM']);
  });

  it('finds an assignment whose check-in moved StartDateTime to the day before, by its occurrence date', async () => {
    db.Attendances.find((a) => a.OccurrenceId === 9007)!.StartDateTime = '2026-12-05T23:40:00';
    expect(named(await pick({ query: 'dev' }), 'Dev Eze').conflicts.map((c) => c.service)).toEqual(['MNL Overflow 11:30AM']);
  });

  it('ignores an assignment whose start falls in the window but whose occurrence is on another date', async () => {
    db.AttendanceOccurrences.find((o) => o.Id === 9007)!.OccurrenceDate = '2026-12-07T00:00:00';
    db.Attendances.find((a) => a.OccurrenceId === 9007)!.StartDateTime = '2026-12-06T11:30:00';
    expect(named(await pick({ query: 'dev' }), 'Dev Eze').conflicts).toEqual([]);
  });

  it('reads the campus of a conflicting team that has none from its place under a campus root', async () => {
    // BNE Audio loses its campus and hangs under the BNE ministry root (59): its 9AM Brisbane service must stay Brisbane.
    db.Groups.find((g) => g.Id === 5002)!.CampusId = null;
    db.Groups.push({ Id: 59, Name: 'BNE Ministry Teams', GroupTypeId: 23, CampusId: null, ParentGroupId: null, IsActive: true });
    // Gus 13:00 Brisbane is 11:00 Manila: it overlaps the 11:30 service only if read as Brisbane.
    const bne = db.Schedules.find((s) => s.Id === 600)!;
    bne.iCalendarContent = bne.iCalendarContent.replace('T090000', 'T130000').replace('T103000', 'T143000');
    const gus = named(await pick({ query: 'gus' }), 'Gus Guest');
    expect(gus.conflicts).toEqual([expect.objectContaining({ campus: 'BNE', team: 'BNE Audio' })]);
  });
});

describe('picker: team member rules', () => {
  const addMember = (personId: number, extra: Record<string, unknown> = {}, person: Record<string, unknown> = {}) => {
    db.People.push({ Id: personId, NickName: `P${personId}`, FirstName: `P${personId}`, LastName: 'Added', PrimaryCampusId: 1, RecordStatusValueId: 3, IsDeceased: false, ...person });
    db.PersonAlias.push({ Id: aliasOf(personId), PersonId: personId });
    db.GroupMembers.push({ Id: 8000 + personId, GroupId: 5001, PersonId: personId, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false, ...extra });
  };

  it('leaves out a pending-status or inactive group member, and a member whose person record is inactive or deceased', async () => {
    addMember(6001, { GroupMemberStatus: 0 });
    addMember(6002, { GroupMemberStatus: 2 });
    addMember(6003, {}, { RecordStatusValueId: 5 });
    addMember(6004, {}, { IsDeceased: true });
    addMember(6005);
    const names = (await pick()).candidates.map((c) => c.name);
    expect(names).toContain('P6005 Added');
    for (const left of ['P6001 Added', 'P6002 Added', 'P6003 Added', 'P6004 Added']) expect(names).not.toContain(left);
  });

  it('keeps every matching member out of the guest list, including those past the member limit', async () => {
    for (let i = 0; i < MEMBER_LIMIT + 6; i++) addMember(6100 + i, {}, { NickName: `Pad${String(i).padStart(3, '0')}`, FirstName: 'Pad', LastName: 'Memberson' });
    const r = await pick({ query: 'memberson' });
    expect(r.candidates).toHaveLength(MEMBER_LIMIT);
    expect(r.candidates.every((c) => c.source === 'team-member')).toBe(true);
    expect(r.truncated).toBe(true);
  });

  it('is not truncated at exactly the member limit, and is truncated one past it', async () => {
    const fill = (n: number) => {
      for (let i = 0; i < n; i++) addMember(6300 + i, {}, { NickName: `Edge${String(i).padStart(3, '0')}`, FirstName: 'Edge', LastName: 'Case' });
    };
    fill(MEMBER_LIMIT);
    const exact = await pick({ query: 'edge case' });
    expect([exact.candidates.length, exact.truncated]).toEqual([MEMBER_LIMIT, false]);
    addMember(6900, {}, { NickName: 'Edge999', FirstName: 'Edge', LastName: 'Case' });
    const over = await pick({ query: 'edge case' });
    expect([over.candidates.length, over.truncated]).toEqual([MEMBER_LIMIT, true]);
  });

  it('is not truncated at exactly the guest limit, and is truncated one past it', async () => {
    const add = (i: number) => {
      db.People.push({ Id: 7000 + i, NickName: `Guesty${i}`, FirstName: 'Guesty', LastName: 'Visitor', PrimaryCampusId: 1, RecordStatusValueId: 3, IsDeceased: false });
      db.PersonAlias.push({ Id: aliasOf(7000 + i), PersonId: 7000 + i });
    };
    for (let i = 0; i < GUEST_LIMIT; i++) add(i);
    const exact = await pick({ query: 'visitor' });
    expect([exact.candidates.length, exact.truncated]).toEqual([GUEST_LIMIT, false]);
    add(GUEST_LIMIT);
    const over = await pick({ query: 'visitor' });
    expect([over.candidates.length, over.truncated]).toEqual([GUEST_LIMIT, true]);
  });

  it('still lists guests when team members matching the same search would have filled the first rows', async () => {
    for (let i = 0; i < 20; i++) addMember(6500 + i, {}, { NickName: `Aa${i}`, FirstName: 'Aa', LastName: 'Aardvark' });
    db.People.push({ Id: 6600, NickName: 'Zed', FirstName: 'Zed', LastName: 'Aardvarkson', PrimaryCampusId: 1, RecordStatusValueId: 3, IsDeceased: false });
    db.PersonAlias.push({ Id: aliasOf(6600), PersonId: 6600 });
    const r = await pick({ query: 'aardvark' });
    expect(r.candidates.filter((c) => c.source === 'guest').map((c) => c.name)).toEqual(['Zed Aardvarkson']);
  });
});

describe('picker: notices', () => {
  it('lists a refused Locations lookup once even though two reads of it ran', async () => {
    installRock({ '/Locations': 403 });
    const r = await pick({ locationId: 1002 });
    expect(r.degraded).toEqual([{ call: 'GET /Locations', status: 403 }]);
  });
});

describe('picker: team roles', () => {
  let membershipId = 9100;
  const hold = (personId: number, GroupRoleId: number, extra: Record<string, unknown> = {}) =>
    db.GroupMembers.push({ Id: membershipId++, GroupId: 5001, PersonId: personId, GroupRoleId, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false, ...extra });
  const rolesOf = (r: PickerResult) => r.candidates.map((c) => [c.name, c.roles]);
  /** Only the role-name lookup, not the team-lead check's read of the same controller. */
  const nameRead = (status: number): FaultWhen => [{ path: '/GroupTypeRoles', status, when: (p) => p.$select === 'Id,Name,Order' }];

  it('names each member by their own membership role in this team', async () => {
    db.GroupMembers.find((m) => m.GroupId === 5001 && m.PersonId === CARA)!.GroupRoleId = 69;
    const r = await pick();
    expect(rolesOf(r)).toEqual([
      ['Ana Reyes', ['Member']],
      ['Ben Cruz', ['Member']],
      ['Cara Diaz', ['Captain']],
      ['Rico Leader', ['Overall Head']],
    ]);
    // The role is never the position being filled.
    expect(r.candidates.flatMap((c) => c.roles)).not.toContain(r.position.name);
    expect(r.degraded).toEqual([]);
  });

  it('shows every role once, in Rock role order and then by name', async () => {
    db.GroupTypeRoles.push({ Id: 99, Name: 'Apprentice', GroupTypeId: 23, IsLeader: false, Order: 4 });
    hold(ANA, 99);
    hold(ANA, 69);
    hold(ANA, 75);
    hold(ANA, 30);
    // A second role id under a name already held is still shown once.
    db.GroupTypeRoles.push({ Id: 97, Name: ' Captain ', GroupTypeId: 23, IsLeader: false, Order: 3 });
    hold(ANA, 97);
    expect(named(await pick(), 'Ana Reyes').roles).toEqual(['Team Leader', 'Captain', 'Apprentice', 'Member']);
  });

  it('adds nothing for an inactive, pending or archived membership', async () => {
    hold(ANA, 75, { GroupMemberStatus: 0 });
    hold(ANA, 69, { GroupMemberStatus: 2 });
    hold(ANA, 55, { IsArchived: true });
    expect(named(await pick(), 'Ana Reyes').roles).toEqual(['Member']);
  });

  it('ignores a role held in another team, for a member and for a guest', async () => {
    hold(ANA, 69, { GroupId: 5003 });
    expect(named(await pick(), 'Ana Reyes').roles).toEqual(['Member']);
    // Gus is a Member of BNE Audio, and only a guest here.
    expect(named(await pick({ query: 'gus' }), 'Gus Guest')).toMatchObject({ source: 'guest', roles: [] });
  });

  it('gives no label for a role id Rock cannot name or a blank name', async () => {
    db.GroupMembers.find((m) => m.GroupId === 5001 && m.PersonId === ANA)!.GroupRoleId = 4242;
    db.GroupTypeRoles.push({ Id: 98, Name: '   ', GroupTypeId: 23, IsLeader: false, Order: 0 });
    db.GroupMembers.find((m) => m.GroupId === 5001 && m.PersonId === BEN)!.GroupRoleId = 98;
    const r = await pick();
    expect(named(r, 'Ana Reyes').roles).toEqual([]);
    expect(named(r, 'Ben Cruz').roles).toEqual([]);
    expect(named(r, 'Cara Diaz').roles).toEqual(['Member']);
  });

  it('labels members in search results and leaves guests beside them unlabelled', async () => {
    globalEditor();
    expect(rolesOf(await pick({ query: 'rey' }))).toEqual([
      ['Ana Reyes', ['Member']],
      ['Greta Reyes', []],
    ]);
  });

  it.each([
    [403, 403],
    [500, null],
  ])('lists the same people with no labels when the role names answer %i', async (status, noticeStatus) => {
    for (let i = 0; i < MEMBER_LIMIT + 5; i++) {
      const personId = 3000 + i;
      db.People.push({ Id: personId, NickName: `Mem${i}`, FirstName: 'Mem', LastName: 'Memberson', PrimaryCampusId: 1, RecordStatusValueId: 3, IsDeceased: false });
      db.PersonAlias.push({ Id: aliasOf(personId), PersonId: personId });
      hold(personId, 30);
    }
    const reads = [{}, { locationId: 1002 }, { query: 'rey' }, { query: 'guest' }, { query: 'dev' }, { query: 'memberson' }, { date: '2026-12-20' }];
    const withoutRoles = ({ candidates, degraded, ...rest }: PickerResult) => ({
      ...rest,
      candidates: candidates.map(({ roles, ...c }) => c),
    });
    const labelled: PickerResult[] = [];
    for (const read of reads) labelled.push(await pick(read));
    expect(labelled.some((r) => r.candidates.some((c) => c.roles.length > 0))).toBe(true);
    expect(labelled.some((r) => r.truncated)).toBe(true);

    installRock({}, nameRead(status));
    for (const [i, read] of reads.entries()) {
      clearLeaderRefusedLookupsForTests();
      const bare = await pick(read);
      expect(bare.candidates.flatMap((c) => c.roles)).toEqual([]);
      expect(withoutRoles(bare)).toEqual(withoutRoles(labelled[i]));
      if (bare.candidates.some((c) => c.source === 'team-member')) {
        expect(bare.degraded).toEqual([{ call: 'GET /GroupTypeRoles', status: noticeStatus }]);
      } else {
        expect(bare.degraded).toEqual(labelled[i].degraded);
      }
    }
  });

  it('leaves the team-lead check alone after the role names are refused', async () => {
    // A leader role only Rock knows about: ME leads MNL Lights only while Rock's leader-role read is made.
    db.GroupTypeRoles.push({ Id: 88, Name: 'Coordinator', GroupTypeId: 23, IsLeader: true, Order: 5 });
    db.GroupMembers.find((m) => m.GroupId === 5003 && m.PersonId === ME)!.GroupRoleId = 88;
    installRock({}, nameRead(403));
    const nameReads = () => rock.callsTo('/GroupTypeRoles').filter((c) => c.params.$select === 'Id,Name,Order');

    expect((await pick()).degraded).toEqual([{ call: 'GET /GroupTypeRoles', status: 403 }]);

    // Without clearing what was remembered: the lead check still asks Rock, the refused name read does not.
    expect(await getLeaderScope()).toMatchObject({ ok: true, data: { usedLeaderRoleFallback: false, degraded: [] } });
    expect((await pick({ groupId: 5003, locationId: 1005 })).degraded).toEqual([{ call: 'GET /GroupTypeRoles', status: 403 }]);
    expect(nameReads()).toHaveLength(1);
  });

  it('reads only the role id from memberships, and only the listed roles by name', async () => {
    // Ben is not listed for this search, so Ben's role is not looked up.
    db.GroupMembers.find((m) => m.GroupId === 5001 && m.PersonId === BEN)!.GroupRoleId = 69;
    await pick({ query: 'ana' });
    const teamRead = rock.callsTo('/GroupMembers').find((c) => String(c.params.$filter).startsWith('GroupId eq 5001'));
    expect(teamRead?.params.$select).toBe('Id,PersonId,GroupRoleId');
    const roleRead = rock.callsTo('/GroupTypeRoles').filter((c) => c.params.$select === 'Id,Name,Order');
    expect(roleRead.map((c) => c.params.$filter)).toEqual(['Id eq 30']);
  });
});
