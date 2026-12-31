/**
 * Fixture data for the leader Roster renders (R3c): made-up people, the stamped sample's teams,
 * services and weeks. Today is Sunday 13 December 2026 in Manila, as in the personal fixtures.
 * Fixtures read only this data and never call a server action.
 */
import type {
  GridOccupant,
  GridOccurrence,
  GridPosition,
  LeaderReadResult,
  LeaderScope,
  LeaderTeam,
  PickerCandidate,
  PickerResult,
  TeamGrid,
} from '@/lib/v3/roster/leader/leaderTypes';
import type { AssignmentStatus } from '@/lib/v3/roster/rosterModel';
import type { LeaderLoaders } from './types';

export const LEADER_USER = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };

export const PEOPLE = [
  'Bea Villanueva',
  'Jun Dela Cruz',
  'Hannah Lim',
  'Tess Navarro-Villaseñor',
  'Paolo Reyes',
  'Ana Lopez',
  'Migs Fernandez',
  'Liza Ramos',
  'Carlo Mendoza',
  'Nico Solis',
  'Ella Flores',
];
export const personIdOf = (index: number) => 101 + index;

/** Team roles by `PEOPLE` index, shown for team members only. Anyone not listed has none. */
const MEMBER_ROLES: Record<number, string[]> = {
  0: ['Team Leader'],
  1: ['Member'],
  2: ['Captain'],
  3: ['Unit Head', 'Documentation and Maintenance Team Leader', 'Captain'],
  5: ['Captain', 'Member'],
  7: ['Team Leader', 'Member'],
  8: ['Member'],
};

/**
 * The leader views' today: Monday 14 December, the day after My roster's Sunday 13 December, so
 * Past opens on Sun 13 Dec as in the stamped past.png while My roster still marks 13 Dec Today.
 */
export const LEADER_TODAY = '2026-12-14';

/** One past Sunday (13 Dec, before LEADER_TODAY), then the six sample weeks. */
export const FIXTURE_DATES = ['2026-12-13', '2026-12-20', '2026-12-27', '2027-01-03', '2027-01-10', '2027-01-17', '2027-01-24'];

export const PRODUCTION: LeaderTeam = { groupId: 1, name: 'Production', campus: 'MNL', timeZone: 'Asia/Manila' };
export const WELCOME_BNE: LeaderTeam = { groupId: 2, name: 'Welcome', campus: 'BNE', timeZone: 'Australia/Brisbane' };
export const WELCOME_MNL: LeaderTeam = { groupId: 3, name: 'Welcome', campus: 'MNL', timeZone: 'Asia/Manila' };
/** A team with one service a day, so each Team grid day band is one column wide. */
export const SECURITY: LeaderTeam = { groupId: 4, name: 'Security', campus: 'MNL', timeZone: 'Asia/Manila' };

const ROLES: Record<number, string[]> = {
  1: ['Director', 'Camera 1', 'Camera 2', 'Screens', 'Lighting', 'Audio', 'Stage manager'],
  2: ['Team lead', 'Main doors', 'Balcony', 'Welcome desk'],
  3: ['Team lead', 'Main doors', 'Balcony', 'Welcome desk'],
  4: ['Team lead', 'Main doors', 'Car park'],
};
const TIMES: Record<number, string[]> = { 1: ['09:00', '11:30', '16:00'], 2: ['10:00', '17:00'], 3: ['09:00', '11:30', '16:00'], 4: ['09:00'] };
const MEMBERS: Record<number, number[]> = { 1: [0, 1, 2, 3, 4, 5, 6], 2: [7, 8, 2, 3, 4, 5], 3: [7, 8, 2, 3, 4, 5], 4: [1, 4, 6, 8, 9, 10] };
const SHIFT = [4, 0, 3, 1, 5, 2, 4];
const STATUS: AssignmentStatus[] = ['confirmed', 'needs-response', 'declined'];
/** Hannah (a Production member) is away on 20 December; Liza (a guest in Production) on 27 December. */
export const BLACKOUTS = [
  { person: 2, date: '2026-12-20' },
  { person: 7, date: '2026-12-27' },
];

const service = (time: string) => (time < '12:00' ? 'Sunday AM' : 'Sunday PM');
const scheduleIdOf = (groupId: number, t: number) => groupId * 10 + t + 1;

function occupantsFor(groupId: number, d: number, t: number, r: number, next: () => number, overlap: boolean): GridOccupant[] {
  const members = MEMBERS[groupId];
  // overlap: Bea also holds Camera 2 at 9 AM on 20 Dec, two duties at one time.
  if (overlap && groupId === 1 && d === 1 && t === 0 && r === 2) {
    return [{ attendanceId: next(), personId: personIdOf(0), name: PEOPLE[0], status: 'needs-response', declineReasonId: null }];
  }
  let p = members[(r + SHIFT[d] + t) % members.length];
  const empty = d === 1 && t === 0 ? r === 2 || r === 6 : (d === 1 && p === 2) || (r + d + t) % 5 === 0 || (d === 4 && r === 1);
  if (d === 1 && t === 0 && r === 4) p = 7;
  if (empty) return [];
  const declined = d === 1 && t === 0 ? r === 3 : (r + d + 2 * t) % 11 === 0;
  const status = STATUS[declined ? 2 : (r + d + t) % 2 ? 0 : 1];
  const out: GridOccupant[] = [{ attendanceId: next(), personId: personIdOf(p), name: PEOPLE[p], status, declineReasonId: null }];
  // Camera 1, 20 Dec, 9 AM is shared: Jun pending and Carlo accepted.
  if (groupId === 1 && d === 1 && t === 0 && r === 1) {
    out.push({ attendanceId: next(), personId: personIdOf(8), name: PEOPLE[8], status: 'confirmed', declineReasonId: null });
  }
  return out;
}

export function fixtureGrid(team: LeaderTeam, { empty = false, overlap = false } = {}): TeamGrid {
  let id = team.groupId * 10000;
  const next = () => ++id;
  const roles = ROLES[team.groupId] ?? ROLES[3];
  const times = TIMES[team.groupId] ?? TIMES[3];
  const positions: GridPosition[] = roles.map((name, r) => ({
    locationId: team.groupId * 100 + r,
    name,
    scheduleIds: times.map((_, t) => scheduleIdOf(team.groupId, t)),
  }));
  const occurrences: GridOccurrence[] = empty
    ? []
    : FIXTURE_DATES.flatMap((date, d) =>
        times.map((time, t) => {
          const cells = positions.map((p, r) => {
            const occupants = occupantsFor(team.groupId, d, t, r, next, overlap);
            return { locationId: p.locationId, occupants, gap: !occupants.some((o) => o.status !== 'declined') };
          });
          const scheduleId = scheduleIdOf(team.groupId, t);
          return {
            key: `${scheduleId}:${date}`,
            scheduleId,
            service: service(time),
            date,
            startTime: time,
            endTime: null,
            timeZone: team.timeZone,
            cells,
            gapCount: cells.filter((c) => c.gap).length,
          };
        }),
      );
  return { team, from: FIXTURE_DATES[0], to: FIXTURE_DATES[FIXTURE_DATES.length - 1], positions, occurrences, unsupportedSchedules: [], degraded: [] };
}

export function fixtureScope(teams: LeaderTeam[] = [PRODUCTION, WELCOME_MNL, WELCOME_BNE]): LeaderScope {
  const campuses = [...new Set(teams.map((t) => t.campus).filter((c): c is NonNullable<typeof c> => c !== null))];
  return { personId: 999, isLeader: true, teams, campuses, usedLeaderRoleFallback: false, degraded: [] };
}

const TEAMS = [PRODUCTION, WELCOME_BNE, WELCOME_MNL, SECURITY];

function fixturePeople(groupId: number, date: string, query: string): PickerResult {
  const team = TEAMS.find((t) => t.groupId === groupId) ?? PRODUCTION;
  const members = MEMBERS[groupId] ?? MEMBERS[3];
  const q = query.trim().toLowerCase();
  const candidates: PickerCandidate[] = PEOPLE.map((name, i) => ({ name, i }))
    .filter(({ name, i }) => (q ? name.toLowerCase().includes(q) : members.includes(i)))
    .map(({ name, i }) => {
      const blackout = BLACKOUTS.some((b) => b.person === i && b.date === date) ? { reason: 'Family trip' } : null;
      return {
        personId: personIdOf(i),
        name,
        campus: team.campus,
        source: members.includes(i) ? 'team-member' : 'guest',
        roles: members.includes(i) ? (MEMBER_ROLES[i] ?? []) : [],
        blackout,
        unassignable: blackout !== null,
        unassignableReason: blackout ? 'blackout' : null,
        conflicts: [],
      };
    });
  return {
    team,
    position: { locationId: groupId * 100, name: ROLES[groupId]?.[0] ?? '' },
    occurrence: { scheduleId: scheduleIdOf(groupId, 0), service: 'Sunday AM', date, startTime: '09:00', endTime: null, timeZone: team.timeZone },
    query,
    candidates,
    truncated: false,
    degraded: [],
  };
}

export type FixtureGridMode = 'ready' | 'overlap' | 'loading' | 'empty' | 'error' | 'refused' | 'long-names' | 'set-up';

/** Names as Rock has them (runsheet#361): long, with a slash, that must wrap at words. */
const LONG_NAMES = ['Troubleshooters', 'Documentation/Maintenance'];

/** A day with ingress and egress, a declined person beside one who serves, and a place whose only person declined. */
function setUpGrid(team: LeaderTeam): TeamGrid {
  const grid = fixtureGrid(team);
  const DAY: [name: string, start: string][] = [
    ['MNL Ingress', '00:00'],
    ['MNL Metrotent 10AM 01/03', '10:00'],
    ['MNL Metrotent 4PM 01/03', '16:00'],
    ['MNL Egress', '20:00'],
  ];
  let id = 90000;
  const who = (index: number, status: AssignmentStatus): GridOccupant => ({ attendanceId: ++id, personId: personIdOf(index), name: PEOPLE[index], status, declineReasonId: null });
  // One row per position, one entry per service of DAY.
  const ROWS: GridOccupant[][][] = [
    [[who(0, 'confirmed')], [who(1, 'declined'), who(0, 'confirmed')], [who(2, 'declined'), who(4, 'needs-response')], [who(4, 'needs-response')]],
    [[], [who(3, 'needs-response')], [who(5, 'declined')], []],
    [[who(6, 'needs-response'), who(3, 'confirmed')], [who(6, 'confirmed')], [], [who(2, 'declined')]],
  ];
  const positions = grid.positions.slice(0, ROWS.length).map((p) => ({ ...p, scheduleIds: DAY.map((_, t) => 901 + t) }));
  const occurrences = DAY.map(([service, startTime], t) => {
    const cells = positions.map((p, r) => ({ locationId: p.locationId, occupants: ROWS[r][t], gap: ROWS[r][t].every((o) => o.status === 'declined') }));
    return { key: `${901 + t}:2027-01-03`, scheduleId: 901 + t, service, date: '2027-01-03', startTime, endTime: null, timeZone: team.timeZone, cells, gapCount: cells.filter((c) => c.gap).length };
  });
  return { ...grid, positions, occurrences };
}

/** Fixture reads. `error` fails the first read only, so Try again recovers. */
export function fixtureLoaders(mode: FixtureGridMode = 'ready'): LeaderLoaders {
  let failures = mode === 'error' ? 1 : 0;
  return {
    grid: ({ groupId }): Promise<LeaderReadResult<TeamGrid>> => {
      const team = TEAMS.find((t) => t.groupId === groupId) ?? PRODUCTION;
      if (mode === 'loading') return new Promise(() => undefined);
      if (mode === 'refused') {
        return Promise.resolve({ ok: false, kind: 'refused', call: 'GET /AttendanceOccurrences', status: 403, error: 'Refused' });
      }
      if (failures > 0) {
        failures -= 1;
        return Promise.resolve({ ok: false, kind: 'read-failed', error: 'Could not read the roster.' });
      }
      if (mode === 'set-up') return Promise.resolve({ ok: true, data: setUpGrid(team) });
      const grid = fixtureGrid(team, { empty: mode === 'empty', overlap: mode === 'overlap' });
      if (mode === 'long-names') grid.positions = grid.positions.map((p, i) => ({ ...p, name: LONG_NAMES[i] ?? p.name }));
      return Promise.resolve({ ok: true, data: grid });
    },
    people: ({ groupId, date, query }) => Promise.resolve({ ok: true, data: fixturePeople(groupId, date, query ?? '') }),
  };
}
