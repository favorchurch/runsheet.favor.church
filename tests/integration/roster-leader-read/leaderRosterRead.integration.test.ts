/**
 * The leader roster read surfaces end to end, through the server actions, over
 * an in-memory Rock: scope, then a team's grid, then the picker for a gap.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fakeRock, type FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { ANA, BEN, GUS, ME, attendance, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { getLeaderScope, getLeaderTeamGrid, searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';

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

const ok = <T>(result: { ok: boolean; data?: T }): T => {
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result)}`);
  return result.data as T;
};

describe('a leader filling a gap, start to finish', () => {
  it('finds the led teams, sees the gaps in a team\'s grid, and fills one from the picker', async () => {
    const scope = ok(await getLeaderScope());
    const mnl = scope.teams.find((t) => t.name === 'MNL Audio');
    expect(mnl).toBeDefined();

    const grid = ok(await getLeaderTeamGrid({ groupId: mnl!.groupId, from: '2026-12-06', to: '2026-12-06' }));
    const service = grid.occurrences.find((o) => o.key === '557:2026-12-06');
    const gap = service?.cells.find((c) => c.gap);
    expect(gap).toMatchObject({ locationId: 1002, occupants: [expect.objectContaining({ name: 'Ben Cruz', status: 'declined' })] });

    const picker = ok(await searchLeaderPicker({ groupId: mnl!.groupId, locationId: gap!.locationId, scheduleId: service!.scheduleId, date: service!.date, query: '' }));
    expect(picker.position.name).toBe('FOH Engineer');
    const byName = Object.fromEntries(picker.candidates.map((c) => [c.name, c]));
    // Ben has a blackout, Ana is already on another team at this service, Cara is free.
    expect(byName['Ben Cruz']).toMatchObject({ unassignable: true, unassignableReason: 'blackout' });
    expect(byName['Ana Reyes']).toMatchObject({ unassignable: false });
    expect(byName['Ana Reyes'].conflicts.length).toBeGreaterThan(0);
    expect(byName['Cara Diaz']).toMatchObject({ unassignable: false, conflicts: [] });
  });

  it('reads each campus from its own schedules, in its own time zone', async () => {
    const scope = ok(await getLeaderScope());
    const bne = scope.teams.find((t) => t.campus === 'BNE')!;
    const mnl = scope.teams.find((t) => t.name === 'MNL Audio')!;
    const bneGrid = ok(await getLeaderTeamGrid({ groupId: bne.groupId, from: '2026-12-06', to: '2026-12-06' }));
    const mnlGrid = ok(await getLeaderTeamGrid({ groupId: mnl.groupId, from: '2026-12-06', to: '2026-12-06' }));
    expect(bneGrid.occurrences.map((o) => [o.service, o.startTime, o.timeZone])).toEqual([['BNE Sunday 9AM', '09:00', 'Australia/Brisbane']]);
    expect(mnlGrid.occurrences.map((o) => o.timeZone)).toEqual(['Asia/Manila', 'Asia/Manila', 'Asia/Manila']);
    expect(mnlGrid.occurrences.some((o) => o.service.startsWith('BNE'))).toBe(false);
  });

  it('a Brisbane guest search reaches people on every campus', async () => {
    const picker = ok(await searchLeaderPicker({ groupId: 5002, locationId: 1003, scheduleId: 600, date: '2026-12-06', query: 'reyes' }));
    expect(picker.candidates.map((c) => [c.name, c.source, c.campus])).toEqual([
      ['Ana Reyes', 'guest', 'MNL'],
      ['Greta Reyes', 'guest', 'SEL'],
    ]);
  });
});

describe('#246: switched-off schedules and excluded dates', () => {
  it('an active and a switched-off schedule on the same date: only the active one is rostered', async () => {
    const grid = ok(await getLeaderTeamGrid({ groupId: 5001, from: '2026-12-06', to: '2026-12-06' }));
    expect(grid.occurrences.map((o) => o.service)).toEqual(['MNL Crowne 11:30AM', 'MNL Overflow 11:30AM', 'MNL Crowne 3PM']);
  });

  it('the excluded date of an active schedule is gone while the persisted assignment stays in Rock', async () => {
    const grid = ok(await getLeaderTeamGrid({ groupId: 5001, from: '2026-12-20', to: '2026-12-20' }));
    expect(grid.occurrences.map((o) => o.service)).toEqual(['MNL Crowne 11:30AM', 'MNL Overflow 11:30AM']);
    expect(db.Attendances.some((a) => a.OccurrenceId === 9005)).toBe(true);
    expect(JSON.stringify(grid)).not.toContain('3PM');
  });

  it('the active schedule\'s earlier dates keep their roster history', async () => {
    db.AttendanceOccurrences.push({ Id: 9201, GroupId: 5001, LocationId: 1001, ScheduleId: 557, OccurrenceDate: '2026-09-06T00:00:00' });
    db.Attendances.push(attendance(9201, ANA, 'confirmed', { StartDateTime: '2026-09-06T00:00:00' }));
    const grid = ok(await getLeaderTeamGrid({ groupId: 5001, from: '2026-09-01', to: '2026-09-30' }));
    const cell = grid.occurrences.find((o) => o.key === '557:2026-09-06')?.cells.find((c) => c.locationId === 1001);
    expect(cell?.occupants.map((o) => [o.name, o.status])).toEqual([['Ana Reyes', 'confirmed']]);
  });

  it('an assignment on an excluded date does not warn the picker', async () => {
    db.Attendances.push(attendance(9003, BEN, 'confirmed'));
    const picker = ok(await searchLeaderPicker({ groupId: 5001, locationId: 1002, scheduleId: 560, date: '2026-12-13', query: '' }));
    expect(picker.candidates.find((c) => c.name === 'Ben Cruz')?.conflicts).toEqual([]);
  });
});

describe('a yearly schedule without BYMONTH', () => {
  const yearlySundays = () => {
    const row = db.Schedules.find((s: any) => s.Id === 560)!;
    row.iCalendarContent = row.iCalendarContent.replace(/RRULE:[^\r\n]*/, 'RRULE:FREQ=YEARLY;BYDAY=SU');
  };

  it('reads: the grid lists its Sundays across the year, not only in the month of DTSTART', async () => {
    yearlySundays();
    const grid = ok(await getLeaderTeamGrid({ groupId: 5001, from: '2026-12-06', to: '2026-12-14' }));
    expect(grid.occurrences.filter((o) => o.service === 'MNL Overflow 11:30AM').map((o) => o.date)).toEqual(['2026-12-06', '2026-12-13']);
  });

  it('writes: the picker gate accepts a Sunday it runs on and refuses a Monday it does not', async () => {
    yearlySundays();
    const target = { groupId: 5001, locationId: 1002, scheduleId: 560, query: '' };
    expect((await searchLeaderPicker({ ...target, date: '2026-12-13' })).ok).toBe(true);
    expect(await searchLeaderPicker({ ...target, date: '2026-12-14' })).toMatchObject({ ok: false, kind: 'not-found' });
  });
});

describe('a person who leads nothing', () => {
  it('has no scope, and every read for any team is not-found, whatever runsheet access they hold', async () => {
    mockSession.mockResolvedValue(
      leaderSession(300, { rolesMap: { editor: ['2', '46'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'], teamRunsheetCampuses: ['ALL'] } }),
    );
    expect(await getLeaderScope()).toMatchObject({ ok: true, data: { isLeader: false, teams: [], campuses: [] } });
    for (const groupId of [5001, 5002, 5003, 5004, 5005, 19095]) {
      expect(await getLeaderTeamGrid({ groupId, from: '2026-12-06', to: '2026-12-27' })).toMatchObject({ ok: false, kind: 'not-found' });
      expect(await searchLeaderPicker({ groupId, locationId: 1001, scheduleId: 557, date: '2026-12-06', query: 'ana' })).toMatchObject({ ok: false, kind: 'not-found' });
    }
    // Only the membership lookups ran: nothing about any team was read.
    const paths = new Set(rock.calls.map((c) => c.path));
    expect([...paths].sort()).toEqual(['/GroupMembers', '/GroupTypeRoles']);
  });

  it('gets the same not-found for a team that exists and one that does not', async () => {
    mockSession.mockResolvedValue(leaderSession(ANA));
    const real = await getLeaderTeamGrid({ groupId: 5001, from: '2026-12-06', to: '2026-12-06' });
    const fake = await getLeaderTeamGrid({ groupId: 777777, from: '2026-12-06', to: '2026-12-06' });
    expect(real).toEqual(fake);
  });
});

describe('Rock refusals surface as refusals, never as empty data', () => {
  it.each([
    ['scope', '/GroupMembers'],
    ['grid', '/GroupLocations'],
    ['grid', '/Attendances'],
    ['picker', '/PersonScheduleExclusions'],
    ['picker', '/People'],
  ])('a %s read refused on %s names the call', async (surface, path) => {
    installRock({ [path]: 403 });
    const result =
      surface === 'scope'
        ? await getLeaderScope()
        : surface === 'grid'
          ? await getLeaderTeamGrid({ groupId: 5001, from: '2026-12-06', to: '2026-12-06' })
          : await searchLeaderPicker({ groupId: 5001, locationId: 1001, scheduleId: 557, date: '2026-12-06', query: 'gus' });
    expect(result).toMatchObject({ ok: false, kind: 'refused', call: `GET ${path}`, status: 403 });
    expect(JSON.stringify(result)).not.toContain('"data"');
  });

  it('keeps the lookups that already fail soft failing soft, on every surface', async () => {
    installRock({ '/Locations': 401, '/GroupTypeRoles': 401 });
    const scope = ok(await getLeaderScope());
    expect(scope.isLeader).toBe(true);
    expect(scope.degraded).toEqual([{ call: 'GET /GroupTypeRoles', status: 401 }]);
    const grid = ok(await getLeaderTeamGrid({ groupId: 5001, from: '2026-12-06', to: '2026-12-06' }));
    expect(grid.positions.map((p) => p.name)).toEqual(['Position 1001', 'Position 1002']);
    expect(grid.degraded.map((d) => d.call)).toContain('GET /Locations');
  });
});

describe('simultaneous services', () => {
  it('two services on one clock are two occurrences, and the clash is found across campus zones', async () => {
    db.Attendances.push(attendance(9007, GUS, 'pending'));
    const grid = ok(await getLeaderTeamGrid({ groupId: 5001, from: '2026-12-06', to: '2026-12-06' }));
    const clocks = grid.occurrences.filter((o) => o.startTime === '11:30').map((o) => o.key);
    expect(clocks).toEqual(['557:2026-12-06', '560:2026-12-06']);
    const picker = ok(await searchLeaderPicker({ groupId: 5001, locationId: 1001, scheduleId: 557, date: '2026-12-06', query: 'gus' }));
    // BNE 9AM is 07:00 in Manila, so only the simultaneous MNL service clashes with 11:30.
    expect(picker.candidates[0].conflicts.map((c) => [c.service, c.sameService])).toEqual([['MNL Overflow 11:30AM', false]]);
  });
});
