import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fakeRock, type FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { ANA, CARA, DEV, ME, aliasOf, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearLeaderRefusedLookupsForTests, REFUSED_LOOKUP_TTL_MS } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { getLeaderTeamGrid } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import type { TeamGrid } from '@/lib/v3/roster/leader/leaderTypes';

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

function installRock(faults: Record<string, number> = {}) {
  rock = fakeRock(db, { faults });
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

const DECEMBER = { from: '2026-12-06', to: '2026-12-27' };

async function grid(groupId = 5001, range = DECEMBER): Promise<TeamGrid> {
  const result = await getLeaderTeamGrid({ groupId, ...range });
  if (!result.ok) throw new Error(`expected a grid, got ${JSON.stringify(result)}`);
  return result.data;
}

const cell = (g: TeamGrid, key: string, locationId: number) => g.occurrences.find((o) => o.key === key)?.cells.find((c) => c.locationId === locationId);
const brief = (g: TeamGrid, key: string, locationId: number) => cell(g, key, locationId)?.occupants.map((o) => [o.name, o.status]);

describe('team grid: positions', () => {
  it('are exactly the team\'s Rock scheduling locations, with the schedules each is wired to', async () => {
    const g = await grid();
    expect(g.positions).toEqual([
      { locationId: 1001, name: 'Audio Lead', scheduleIds: [557, 558, 559] },
      { locationId: 1002, name: 'FOH Engineer', scheduleIds: [557, 559, 560] },
    ]);
  });

  it('never include another team\'s location, even one used on the same schedule', async () => {
    const ids = (await grid()).positions.map((p) => p.locationId);
    expect(ids).not.toContain(1005);
    expect(ids).not.toContain(1004);
  });

  it('gives a position only a cell at the services it is wired to', async () => {
    const g = await grid();
    expect(g.occurrences.find((o) => o.key === '560:2026-12-06')?.cells.map((c) => c.locationId)).toEqual([1002]);
    expect(g.occurrences.find((o) => o.key === '557:2026-12-06')?.cells.map((c) => c.locationId)).toEqual([1001, 1002]);
  });
});

describe('team grid: services and dates', () => {
  it('lists each service on the dates its own calendar runs it, in date and time order', async () => {
    const g = await grid();
    expect(g.occurrences.map((o) => o.key)).toEqual([
      '557:2026-12-06',
      '560:2026-12-06',
      '559:2026-12-06',
      '560:2026-12-13',
      '559:2026-12-13',
      '557:2026-12-20',
      '560:2026-12-20',
      '557:2026-12-27',
      '560:2026-12-27',
      '559:2026-12-27',
    ]);
  });

  it('omits a switched-off schedule on every date', async () => {
    const g = await grid();
    expect(g.occurrences.some((o) => o.scheduleId === 558)).toBe(false);
    expect(JSON.stringify(g)).not.toContain('5:30PM');
  });

  it('omits an excluded date of an otherwise active schedule and keeps its other dates (#246)', async () => {
    const keys = (await grid()).occurrences.map((o) => o.key);
    expect(keys).not.toContain('557:2026-12-13');
    expect(keys).not.toContain('559:2026-12-20');
    expect(keys).toContain('557:2026-12-20');
    expect(keys).toContain('559:2026-12-13');
  });

  it('never shows an assignment Rock still holds on an excluded date or a switched-off schedule', async () => {
    const g = await grid();
    const attendanceIds = g.occurrences.flatMap((o) => o.cells.flatMap((c) => c.occupants.map((p) => p.attendanceId)));
    const persisted = db.Attendances.filter((a) => [9003, 9005, 9006].includes(a.OccurrenceId)).map((a) => a.Id);
    expect(persisted.length).toBe(3);
    for (const id of persisted) expect(attendanceIds).not.toContain(id);
  });

  it('keeps simultaneous services at one time as separate occurrences', async () => {
    const g = await grid();
    const a = g.occurrences.find((o) => o.key === '557:2026-12-06');
    const b = g.occurrences.find((o) => o.key === '560:2026-12-06');
    expect([a?.startTime, b?.startTime]).toEqual(['11:30', '11:30']);
    expect(brief(g, '560:2026-12-06', 1002)).toEqual([['Dev Eze', 'confirmed']]);
    expect(brief(g, '557:2026-12-06', 1002)).not.toContainEqual(['Dev Eze', 'confirmed']);
  });

  it('uses the schedule\'s own campus-local clock', async () => {
    const g = await grid();
    expect(g.occurrences.find((o) => o.key === '557:2026-12-06')).toMatchObject({ date: '2026-12-06', startTime: '11:30', endTime: '13:30', timeZone: 'Asia/Manila', service: 'MNL Crowne 11:30AM' });
    expect(g.occurrences.find((o) => o.key === '559:2026-12-06')).toMatchObject({ startTime: '15:00', endTime: '17:00' });
  });

  it('reads Brisbane from its own schedule and zone, never shifted to Manila', async () => {
    const g = await grid(5002, { from: '2026-12-06', to: '2026-12-06' });
    expect(g.team).toMatchObject({ campus: 'BNE', timeZone: 'Australia/Brisbane' });
    expect(g.occurrences).toHaveLength(1);
    expect(g.occurrences[0]).toMatchObject({ key: '600:2026-12-06', startTime: '09:00', endTime: '10:30', timeZone: 'Australia/Brisbane', service: 'BNE Sunday 9AM' });
    expect(brief(g, '600:2026-12-06', 1003)).toEqual([['Gus Guest', 'needs-response']]);
  });

  it('is empty, without reading attendance, when no service runs in the window', async () => {
    const g = await grid(5001, { from: '2026-12-07', to: '2026-12-12' });
    expect(g.occurrences).toEqual([]);
    expect(rock.callsTo('/AttendanceOccurrences')).toHaveLength(0);
    expect(rock.callsTo('/Attendances')).toHaveLength(0);
  });

  it('serves one date as the service view', async () => {
    const g = await grid(5001, { from: '2026-12-06', to: '2026-12-06' });
    expect(g.occurrences.map((o) => o.key)).toEqual(['557:2026-12-06', '560:2026-12-06', '559:2026-12-06']);
  });
});

describe('team grid: cells', () => {
  it('shows several people in one cell with the state Rock holds for each', async () => {
    const g = await grid();
    expect(brief(g, '557:2026-12-06', 1001)).toEqual([
      ['Ana Reyes', 'confirmed'],
      ['Ben Cruz', 'needs-response'],
      ['Cara Diaz', 'declined'],
    ]);
    expect(cell(g, '557:2026-12-06', 1001)?.gap).toBe(false);
  });

  it('shows a person once, in their newest live state, when Rock holds a decline and a new request', async () => {
    const ben = cell(await grid(), '557:2026-12-06', 1001)?.occupants.filter((o) => o.name === 'Ben Cruz');
    expect(ben).toHaveLength(1);
    expect(ben?.[0].status).toBe('needs-response');
  });

  it('is a gap when every occupant declined, and rows the scheduler removed do not count', async () => {
    const c = cell(await grid(), '557:2026-12-06', 1002);
    expect(c?.occupants.map((o) => [o.name, o.status])).toEqual([['Ben Cruz', 'declined']]);
    expect(c?.gap).toBe(true);
  });

  it('is a gap when empty, and counts gaps per service', async () => {
    const g = await grid();
    expect(cell(g, '559:2026-12-06', 1001)).toMatchObject({ occupants: [], gap: true });
    expect(g.occurrences.find((o) => o.key === '559:2026-12-06')?.gapCount).toBe(2);
    expect(g.occurrences.find((o) => o.key === '557:2026-12-06')?.gapCount).toBe(1);
  });

  it('assumes no capacity: one pending person fills a position', async () => {
    const c = cell(await grid(), '559:2026-12-13', 1001);
    expect(c?.occupants.map((o) => o.status)).toEqual(['needs-response']);
    expect(c?.gap).toBe(false);
  });

  it('carries the decline reason and the attendance id for a declined person', async () => {
    db.Attendances.find((a) => a.OccurrenceId === 9001 && a.PersonAliasId === aliasOf(CARA))!.DeclineReasonValueId = 729;
    const cara = cell(await grid(), '557:2026-12-06', 1001)?.occupants.find((o) => o.name === 'Cara Diaz');
    expect(cara).toMatchObject({ status: 'declined', declineReasonId: 729 });
    expect(cara?.attendanceId).toBeGreaterThan(0);
  });

  it('keeps a person Rock cannot name, as an unnamed occupant, so a filled position never looks empty', async () => {
    db.PersonAlias = db.PersonAlias.filter((a) => a.PersonId !== ANA);
    const c = cell(await grid(), '557:2026-12-06', 1001);
    expect(c?.occupants.find((o) => o.status === 'confirmed')).toMatchObject({ name: 'Name unavailable', personId: null });
  });

  it('merges duplicate occurrence rows Rock keeps for one slot into one cell', async () => {
    db.AttendanceOccurrences.push({ Id: 9101, GroupId: 5001, LocationId: 1002, ScheduleId: 557, OccurrenceDate: '2026-12-06T00:00:00' });
    db.Attendances.push({ Id: 9901, OccurrenceId: 9101, PersonAliasId: aliasOf(CARA), RSVP: 1, RequestedToAttend: true, ScheduledToAttend: true });
    const c = cell(await grid(), '557:2026-12-06', 1002);
    expect(c?.occupants.map((o) => [o.name, o.status])).toEqual([
      ['Ben Cruz', 'declined'],
      ['Cara Diaz', 'confirmed'],
    ]);
    expect(c?.gap).toBe(false);
  });

  it('ignores another team\'s occurrence on the same position and date', async () => {
    db.AttendanceOccurrences.push({ Id: 9102, GroupId: 5003, LocationId: 1001, ScheduleId: 557, OccurrenceDate: '2026-12-06T00:00:00' });
    db.Attendances.push({ Id: 9902, OccurrenceId: 9102, PersonAliasId: aliasOf(DEV), RSVP: 1, RequestedToAttend: true, ScheduledToAttend: true });
    expect(brief(await grid(), '557:2026-12-06', 1001)).not.toContainEqual(['Dev Eze', 'confirmed']);
  });
});

describe('team grid: authority and input', () => {
  it('answers not-found for a team the person does not lead, the same as for one that does not exist', async () => {
    const notLed = await getLeaderTeamGrid({ groupId: 5003, ...DECEMBER });
    const missing = await getLeaderTeamGrid({ groupId: 987654, ...DECEMBER });
    expect(notLed).toMatchObject({ ok: false, kind: 'not-found' });
    expect(notLed).toEqual(missing);
    expect(rock.callsTo('/GroupLocations')).toHaveLength(0);
    expect(rock.callsTo('/AttendanceOccurrences')).toHaveLength(0);
  });

  it('answers not-found for a non-leader whatever runsheet access they hold', async () => {
    mockSession.mockResolvedValue(
      leaderSession(300, { rolesMap: { editor: ['2'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] } }),
    );
    for (const groupId of [5001, 5002, 5003, 5004]) {
      expect(await getLeaderTeamGrid({ groupId, ...DECEMBER })).toMatchObject({ ok: false, kind: 'not-found' });
    }
    expect(rock.callsTo('/GroupLocations')).toHaveLength(0);
  });

  it('answers not-found for a team the person only serves on', async () => {
    mockSession.mockResolvedValue(leaderSession(ANA));
    expect(await getLeaderTeamGrid({ groupId: 5001, ...DECEMBER })).toMatchObject({ ok: false, kind: 'not-found' });
  });

  it.each([
    [{ groupId: 5001, from: '2026-13-01', to: '2026-12-27' }],
    [{ groupId: 5001, from: '2026-12-27', to: '2026-12-06' }],
    [{ groupId: 5001, from: '2026-01-01', to: '2027-12-31' }],
    [{ groupId: 0, ...DECEMBER }],
    [{ groupId: 5001, from: '2026-12-06', to: '2026-12-27', extra: 1 }],
    [{ groupId: '5001', ...DECEMBER }],
  ])('rejects the unreadable request %j before reading anything', async (input) => {
    expect(await getLeaderTeamGrid(input as any)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(rock.calls).toHaveLength(0);
  });
});

describe('team grid: Rock refusals and failures', () => {
  it.each(['/GroupLocations', '/Schedules', '/AttendanceOccurrences', '/Attendances', '/PersonAlias', '/People'])(
    'a refused %s read is a typed refusal naming the call, never an empty grid',
    async (path) => {
      installRock({ [path]: 401 });
      const result = await getLeaderTeamGrid({ groupId: 5001, ...DECEMBER });
      expect(result).toMatchObject({ ok: false, kind: 'refused', call: `GET ${path}`, status: 401 });
      expect(result).not.toHaveProperty('data');
    },
  );

  it('reports a 403 as a refusal too', async () => {
    installRock({ '/Attendances': 403 });
    expect(await getLeaderTeamGrid({ groupId: 5001, ...DECEMBER })).toMatchObject({ ok: false, kind: 'refused', call: 'GET /Attendances', status: 403 });
  });

  it('reports other Rock failures as a read failure', async () => {
    installRock({ '/Schedules': 500 });
    expect(await getLeaderTeamGrid({ groupId: 5001, ...DECEMBER })).toMatchObject({ ok: false, kind: 'read-failed' });
  });

  it('keeps position names failing soft: refused names fall back and the grid says so', async () => {
    installRock({ '/Locations': 401 });
    const g = await grid();
    expect(g.positions.map((p) => p.name)).toEqual(['Position 1001', 'Position 1002']);
    expect(g.degraded).toEqual([{ call: 'GET /Locations', status: 401 }]);
    expect(cell(g, '557:2026-12-06', 1001)?.occupants).toHaveLength(3);
  });

  it('does not repeat a refused soft lookup until the refusal memory lapses', async () => {
    installRock({ '/Locations': 403 });
    await grid();
    await grid();
    expect(rock.callsTo('/Locations')).toHaveLength(1);
    const now = Date.now();
    const spy = jest.spyOn(Date, 'now').mockReturnValue(now + REFUSED_LOOKUP_TTL_MS + 1);
    const again = await grid();
    spy.mockRestore();
    expect(rock.callsTo('/Locations')).toHaveLength(2);
    expect(again.degraded).toEqual([{ call: 'GET /Locations', status: 403 }]);
  });

  it('reads schedules and attendance fresh, so a retired service or a new status never lingers', async () => {
    await grid();
    for (const path of ['/Schedules', '/AttendanceOccurrences', '/Attendances', '/GroupLocations']) {
      expect(rock.callsTo(path).length).toBeGreaterThan(0);
      expect(rock.callsTo(path).every((c) => c.noCache)).toBe(true);
    }
  });

  it('asks Rock for no contact data', async () => {
    await grid();
    const selects = rock.calls.map((c) => String(c.params.$select || ''));
    expect(selects.join(',')).not.toMatch(/Email|Phone|Address|Birth/i);
  });
});

describe('team grid: Rock wiring', () => {
  it('asks Rock to expand the schedules of each position, or Rock would send none', async () => {
    await grid();
    const call = rock.callsTo('/GroupLocations')[0];
    expect(call.params.$expand).toBe('Schedules');
    expect(String(call.params.$select)).toContain('Schedules/Id');
    // A fake that sends schedules only when asked proves the positions got them.
    expect((await grid()).positions.every((p) => p.scheduleIds.length > 0)).toBe(true);
  });

  it('names a person Rock knows by alias but has no People row for', async () => {
    db.People = db.People.filter((p) => p.Id !== ANA);
    const c = cell(await grid(), '557:2026-12-06', 1001);
    expect(c?.occupants.find((o) => o.status === 'confirmed')).toMatchObject({ name: 'Name unavailable', personId: ANA });
  });

  it('names a person whose People row holds no name', async () => {
    Object.assign(db.People.find((p) => p.Id === ANA)!, { NickName: '', FirstName: '', LastName: '' });
    expect(cell(await grid(), '557:2026-12-06', 1001)?.occupants.find((o) => o.status === 'confirmed')?.name).toBe('Name unavailable');
  });
});

describe('team grid: schedules this roster cannot expand', () => {
  it('reports an active schedule with an hourly rule instead of dropping it silently', async () => {
    db.Schedules.find((s) => s.Id === 560)!.iCalendarContent = db.Schedules.find((s) => s.Id === 560)!.iCalendarContent.replace('RRULE:FREQ=WEEKLY;UNTIL=20270329T000000;BYDAY=SU', 'RRULE:FREQ=HOURLY;INTERVAL=2');
    const g = await grid();
    expect(g.unsupportedSchedules).toEqual([{ scheduleId: 560, service: 'MNL Overflow 11:30AM' }]);
    expect(g.occurrences.some((o) => o.scheduleId === 560)).toBe(false);
  });

  it('lists the services of an active monthly schedule, with excluded dates left out', async () => {
    const s = db.Schedules.find((s) => s.Id === 560)!;
    s.iCalendarContent = s.iCalendarContent.replace('RRULE:FREQ=WEEKLY;UNTIL=20270329T000000;BYDAY=SU', 'EXDATE:20261220/P1D\r\nRRULE:FREQ=MONTHLY;BYDAY=3SU');
    const g = await grid(5001, { from: '2026-12-01', to: '2027-01-31' });
    expect(g.unsupportedSchedules).toEqual([]);
    expect(g.occurrences.filter((o) => o.scheduleId === 560).map((o) => o.date)).toEqual(['2027-01-17']);
  });

  it('lists the services of an active monthly schedule on its dates', async () => {
    const s = db.Schedules.find((s) => s.Id === 560)!;
    s.iCalendarContent = s.iCalendarContent.replace('RRULE:FREQ=WEEKLY;UNTIL=20270329T000000;BYDAY=SU', 'RRULE:FREQ=MONTHLY;BYDAY=3SU');
    const g = await grid(5001, { from: '2026-12-01', to: '2027-01-31' });
    expect(g.occurrences.filter((o) => o.scheduleId === 560).map((o) => o.date)).toEqual(['2026-12-20', '2027-01-17']);
  });

  it('reports nothing when every schedule is a weekly or daily rule', async () => {
    expect((await grid()).unsupportedSchedules).toEqual([]);
  });

  it('does not report an hourly schedule that is switched off', async () => {
    const s = db.Schedules.find((s) => s.Id === 558)!;
    s.iCalendarContent = s.iCalendarContent.replace('RRULE:FREQ=WEEKLY;UNTIL=20270329T000000;BYDAY=SU', 'RRULE:FREQ=HOURLY');
    expect((await grid()).unsupportedSchedules).toEqual([]);
  });
});

describe('team grid: a long-running weekly schedule', () => {
  it('still appears when it began more than ten years ago', async () => {
    const s = db.Schedules.find((s) => s.Id === 560)!;
    s.iCalendarContent = s.iCalendarContent.replace(/20260816/g, '20130505').replace('RRULE:FREQ=WEEKLY;UNTIL=20270329T000000;BYDAY=SU', 'RRULE:FREQ=WEEKLY;BYDAY=SU');
    s.EffectiveStartDate = null;
    s.EffectiveEndDate = null;
    expect((await grid()).occurrences.filter((o) => o.scheduleId === 560).map((o) => o.date)).toEqual(['2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27']);
  });

  it('omits every date of a week-long exclusion', async () => {
    const s = db.Schedules.find((s) => s.Id === 560)!;
    s.iCalendarContent = s.iCalendarContent.replace('RRULE:', 'EXDATE:20261213/P8D\r\nRRULE:');
    expect((await grid()).occurrences.filter((o) => o.scheduleId === 560).map((o) => o.date)).toEqual(['2026-12-06', '2026-12-27']);
  });
});

describe('team grid: photo and initials fields (viewer reads only)', () => {
  const team = { groupId: 5001, name: 'MNL Audio', campus: 'MNL', timeZone: 'Asia/Manila' } as const;
  const occupants = (g: TeamGrid) => g.occurrences.flatMap((o) => o.cells.flatMap((c) => c.occupants));

  it('gives a leader exactly the fields they always had, with no initials or photo flag', async () => {
    const g = await grid();
    const all = occupants(g);
    expect(all.length).toBeGreaterThan(0);
    for (const occupant of all) {
      expect(Object.keys(occupant).sort()).toEqual(['attendanceId', 'declineReasonId', 'name', 'personId', 'status']);
    }
    expect(rock.callsTo('/People').map((c) => String(c.params.$select)).join(',')).not.toMatch(/PhotoId/);
  });

  it('adds initials and a photo flag to every person when the viewer asks, and nothing else changes', async () => {
    db.People.find((p) => p.Id === ANA)!.PhotoId = 41;
    const { loadTeamGrid } = await import('@/server-actions/v3/roster/leader/read/teamGrid');
    const plain = await loadTeamGrid(team, DECEMBER.from, DECEMBER.to, []);
    const withPhotos = await loadTeamGrid(team, DECEMBER.from, DECEMBER.to, [], { photos: true });
    const strip = (g: TeamGrid) => JSON.parse(JSON.stringify(g, (k, v) => (k === 'initials' || k === 'hasPhoto' ? undefined : v)));
    expect(strip(withPhotos)).toEqual(plain);
    const ana = occupants(withPhotos).find((o) => o.personId === ANA);
    expect(ana).toMatchObject({ initials: 'AR', hasPhoto: true });
    expect(occupants(withPhotos).find((o) => o.personId === CARA)).toMatchObject({ initials: 'CD', hasPhoto: false });
    expect(rock.callsTo('/People').map((c) => String(c.params.$select)).join(',')).toMatch(/PhotoId/);
  });

  it('draws a question mark for a person Rock cannot name, and no photo', async () => {
    db.Attendances.push({ Id: 99001, OccurrenceId: 9001, PersonAliasId: 987650, RSVP: 1, RequestedToAttend: true, ScheduledToAttend: true, StartDateTime: '2026-12-06T00:00:00' });
    const { loadTeamGrid } = await import('@/server-actions/v3/roster/leader/read/teamGrid');
    const g = await loadTeamGrid(team, DECEMBER.from, DECEMBER.to, [], { photos: true });
    expect(occupants(g).find((o) => o.attendanceId === 99001)).toMatchObject({ name: 'Name unavailable', initials: '?', hasPhoto: false });
  });
});
