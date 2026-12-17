import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fakeRock, type FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { CARA, DEV, GUS, ME, aliasOf, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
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

function useRock(faults: Record<string, number> = {}) {
  rock = fakeRock(db, { faults });
  mockGet.mockImplementation(rock.get as any);
}

beforeEach(() => {
  clearLeaderRefusedLookupsForTests();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = leaderWorld();
  useRock();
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

  it('puts matching team members ahead of guests found across Rock', async () => {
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

  it('finds guests from other campuses, and leaves out inactive and deceased people', async () => {
    const r = await pick({ query: 'guest' });
    expect(r.candidates.map((c) => [c.name, c.source, c.campus])).toEqual([['Gus Guest', 'guest', 'BNE']]);
  });

  it('matches every word of a multi-word search', async () => {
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

describe('picker: what is read about a person', () => {
  it('returns name and campus only, never contact data', async () => {
    const r = await pick({ query: 'guest' });
    expect(Object.keys(r.candidates[0]).sort()).toEqual(['blackout', 'campus', 'conflicts', 'name', 'personId', 'source', 'unassignable', 'unassignableReason']);
    const text = JSON.stringify(r);
    expect(text).not.toContain('example.test');
    expect(text).not.toContain('5550100');
  });

  it('never asks Rock for contact fields', async () => {
    await pick({ query: 'guest' });
    const peopleSelects = rock.callsTo('/People').map((c) => String(c.params.$select));
    expect(peopleSelects.length).toBeGreaterThan(0);
    for (const select of peopleSelects) expect(select).toBe('Id,NickName,FirstName,LastName,PrimaryCampusId');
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
      useRock({ [path]: 401 });
      const result = await searchLeaderPicker({ ...TARGET, query: 'guest' });
      expect(result).toMatchObject({ ok: false, kind: 'refused', call: `GET ${path}`, status: 401 });
      expect(result).not.toHaveProperty('data');
    },
  );

  it('keeps the role-name lookup on a conflict failing soft', async () => {
    useRock({ '/Locations': 403 });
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
