/**
 * Fixture data for the read-only Team grid renders (#335): made-up people and the stamped
 * prototype's teams, services and weeks, so each render reproduces the stamped state. Today is
 * Sunday 20 December 2026 in Manila. Fixtures read only this data and never call a server action.
 */
import type {
  GridOccupant,
  GridOccurrence,
  GridPosition,
  LeaderReadResult,
  TeamGrid,
} from '@/lib/v3/roster/leader/leaderTypes';
import type { ViewerScope, ViewerTeam } from '@/lib/v3/roster/viewer/viewerTypes';
import { addIsoDays } from '@/lib/v3/roster/rosterModel';
import { assignment } from '../fixtureData';
import type { MyAssignment } from '../model';
import type { ViewerLoaders } from './types';

/** The Team grid's today: the Sunday the stamped windows start on. */
export const VIEWER_TODAY = '2026-12-20';
const WINDOW = 42;

export const BEA = 'Bea Villanueva';
export const BEA_ID = 301;
export const KAT = 'Kat Aquino';
export const KAT_ID = 302;
export const VOLUNTEER_USER = { name: BEA, initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' };
export const STAFF_USER = { name: KAT, initials: 'KA', campus: 'Manila', email: 'kat.aquino@example.org' };

type TeamKey = 'production' | 'worship' | 'welcome' | 'kids' | 'parking' | 'prayer';

interface TeamSpec {
  id: number;
  name: string;
  positions: string[];
  services: { label: string; start: string; service: string }[];
  christmasEve?: boolean;
  /** Positions that hold two people. */
  double?: Record<string, number>;
  people: string[];
}

const AM = { service: 'Sunday AM' };
const PM = { service: 'Sunday PM' };
const SPECS: Record<TeamKey, TeamSpec> = {
  production: {
    id: 11,
    name: 'Production',
    positions: ['Director', 'Camera 1', 'Camera 2', 'Screens', 'Lighting', 'Audio', 'Stage manager'],
    services: [
      { label: '9:00 AM', start: '09:00', ...AM },
      { label: '11:30 AM', start: '11:30', ...AM },
      { label: '4:00 PM', start: '16:00', ...PM },
    ],
    christmasEve: true,
    people: ['Bea Villanueva', 'Jun Dela Cruz', 'Carlo Mendoza', 'Tess Navarro-Villaseñor', 'Liza Ramos', 'Ana Lopez', 'Migs Fernandez', 'Hannah Lim', 'Paolo Reyes', 'Rafa Tolentino', 'Joy Mercado', 'Enzo Garcia'],
  },
  worship: {
    id: 12,
    name: 'Worship',
    positions: ['Worship leader', 'Vocals', 'Keys', 'Acoustic guitar', 'Electric guitar', 'Bass', 'Drums'],
    services: [
      { label: '9:00 AM', start: '09:00', ...AM },
      { label: '4:00 PM', start: '16:00', ...PM },
    ],
    christmasEve: true,
    double: { Vocals: 2 },
    people: ['Bea Villanueva', 'Paolo Reyes', 'Andrea Tan', 'Gabby Ramos', 'JM Castillo', 'Kat Aquino', 'Nico Bautista', 'Rhea Navarro', 'Luis Ocampo', 'Joy Mercado', 'Marco Sison', 'Ella Cruz'],
  },
  welcome: {
    id: 13,
    name: 'Welcome',
    positions: ['Greeter lead', 'Greeters', 'Ushers', 'Info desk'],
    services: [
      { label: '9:00 AM', start: '09:00', ...AM },
      { label: '11:30 AM', start: '11:30', ...AM },
      { label: '4:00 PM', start: '16:00', ...PM },
    ],
    double: { Greeters: 2, Ushers: 2 },
    people: ['Hannah Lim', 'Jopet Manalo', 'Trish Villanueva', 'Ella Cruz', 'Marco Sison', 'Rhea Navarro', 'Andrea Tan', 'Enzo Garcia', 'Luis Ocampo', 'Kat Aquino'],
  },
  kids: {
    id: 14,
    name: 'Kids',
    positions: ['Kids lead', 'Toddlers', 'Big kids', 'Check-in'],
    services: [
      { label: '9:00 AM', start: '09:00', ...AM },
      { label: '11:30 AM', start: '11:30', ...AM },
    ],
    double: { Toddlers: 2, 'Big kids': 2 },
    people: ['Joy Mercado', 'Trish Villanueva', 'Gabby Ramos', 'JM Castillo', 'Nico Bautista', 'Ella Cruz', 'Hannah Lim', 'Rafa Tolentino'],
  },
  parking: {
    id: 15,
    name: 'Parking',
    positions: ['Parking lead', 'Gate'],
    services: [{ label: '9:00 AM', start: '09:00', ...AM }],
    people: ['Jopet Manalo', 'Luis Ocampo', 'Marco Sison'],
  },
  prayer: {
    id: 16,
    name: 'Prayer',
    positions: ['Prayer lead', 'Altar team'],
    services: [{ label: '9:00 AM', start: '09:00', ...AM }],
    people: ['Rhea Navarro', 'Andrea Tan', 'Ella Cruz'],
  },
};

const VIEWER_TEAM = (key: TeamKey, via: ViewerTeam['via']): ViewerTeam => ({
  groupId: SPECS[key].id,
  name: SPECS[key].name,
  campus: 'MNL',
  timeZone: 'Asia/Manila',
  led: false,
  via,
});

export const FIXTURE_TEAM_IDS = { production: SPECS.production.id, worship: SPECS.worship.id };

/** Bea is on Production alone, or on Production and Worship. */
export function volunteerScope(teams: TeamKey[] = ['production']): ViewerScope {
  return { personId: BEA_ID, kind: 'member', teams: teams.map((k) => VIEWER_TEAM(k, 'member')), campuses: ['MNL'], staffCampus: null, usedLeaderRoleFallback: false, degraded: [] };
}

/** Kat is Manila staff: every Manila team, none of her own. */
export function staffScope(): ViewerScope {
  const keys: TeamKey[] = ['kids', 'parking', 'prayer', 'production', 'welcome', 'worship'];
  return { personId: KAT_ID, kind: 'staff', teams: keys.map((k) => VIEWER_TEAM(k, 'staff')), campuses: ['MNL'], staffCampus: 'MNL', usedLeaderRoleFallback: false, degraded: [] };
}

/** Bea's own roster beside the Team grid, as marked on the stamped calendar. */
export function viewerAssignments(): MyAssignment[] {
  const base = { service: 'Sunday Service', role: 'Service Producer', team: 'Production' };
  return [
    assignment({ attendanceId: 201, date: '2026-12-13', startTime: '09:00', status: 'confirmed', ...base }),
    assignment({ attendanceId: 202, date: '2026-12-20', startTime: '09:00', status: 'needs-response', ...base }),
    assignment({ attendanceId: 203, date: '2026-12-24', service: 'Christmas Eve Candlelight Service', startTime: '18:00', role: 'Assistant Service Producer', team: 'Production', status: 'confirmed' }),
  ];
}

// ----- the stamped prototype's grid, ported so the renders match -----

const PHOTO: Record<string, number> = { 'Jun Dela Cruz': 1, 'Liza Ramos': 2, 'Ana Lopez': 3, 'Paolo Reyes': 4, 'Hannah Lim': 5, 'Migs Fernandez': 6, 'Joy Mercado': 7, 'Rafa Tolentino': 8 };
// Named colours only: V3 source carries no raw colour values outside tokens.css.
const TILE = ['lightgray', 'lightsteelblue', 'darkseagreen', 'tan', 'lightblue', 'thistle', 'wheat', 'rosybrown', 'lightcyan'];
const SHOULDERS = ['gray', 'steelblue', 'seagreen', 'sienna', 'cadetblue', 'purple', 'olive', 'slateblue', 'teal'];

const ALL_PEOPLE = [...new Set(Object.values(SPECS).flatMap((s) => s.people))];
const personIdOf = (name: string) => (name === BEA ? BEA_ID : name === KAT ? KAT_ID : 400 + ALL_PEOPLE.indexOf(name));
const nameOf = (personId: number) => (personId === BEA_ID ? BEA : personId === KAT_ID ? KAT : ALL_PEOPLE[personId - 400]);

/** A stand-in for a Rock profile photo: a soft portrait-toned tile, as in the stamped renders. */
export function fixturePhotoSrc(_groupId: number, personId: number): string {
  return drawnFace(PHOTO[nameOf(personId) ?? ''] ?? 1);
}

/** A drawn sample face, 1 to 8: nobody's likeness. */
export function drawnFace(p: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="${TILE[p]}"/><circle cx="12" cy="9.5" r="4.6" fill="peru" fill-opacity="0.8"/><path d="M3 24c1-6 5-8.5 9-8.5s8 2.5 9 8.5z" fill="${SHOULDERS[p]}" fill-opacity="0.7"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function rnd(seed: string): number {
  let h = 2166136261;
  for (const c of seed) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

type Mark = 'c' | 'n' | 'd';
const PIN: Record<string, [string, Mark][]> = {
  'production|2026-12-20|9:00 AM|Audio': [[BEA, 'c']],
  'production|2026-12-20|9:00 AM|Screens': [['Tess Navarro-Villaseñor', 'd']],
  'production|2026-12-20|11:30 AM|Camera 1': [],
  'production|2026-12-20|9:00 AM|Camera 1': [['Jun Dela Cruz', 'n'], ['Carlo Mendoza', 'c']],
  'production|2026-12-20|4:00 PM|Lighting': [['Migs Fernandez', 'c'], ['Joy Mercado', 'd']],
  'production|2026-12-24|7:00 PM|Audio': [[BEA, 'n']],
  'worship|2026-12-20|9:00 AM|Vocals': [[BEA, 'c'], ['Andrea Tan', 'c']],
  'worship|2026-12-24|7:00 PM|Vocals': [[BEA, 'n'], ['Rhea Navarro', 'd']],
  'worship|2026-12-20|4:00 PM|Keys': [],
};

function occupantsOf(key: TeamKey, date: string, time: string, position: string, past: boolean): [string, Mark][] {
  const t = SPECS[key];
  const id = [key, date, time, position].join('|');
  if (PIN[id]) return PIN[id];
  const r = rnd(id);
  const n = t.double?.[position] ?? 1;
  const out: [string, Mark][] = [];
  if (!past && r < 0.13) return [];
  for (let i = 0; i < n; i += 1) {
    const rr = rnd(id + i);
    let name = t.people[Math.floor(rr * t.people.length * 7) % t.people.length];
    if (name === BEA) name = t.people[(t.people.indexOf(name) + 3) % t.people.length];
    if (out.some((o) => o[0] === name)) continue;
    out.push([name, past ? (rr < 0.12 ? 'd' : 'c') : rr < 0.09 ? 'd' : rr < 0.37 ? 'n' : 'c']);
  }
  return out;
}

const STATUS = { c: 'confirmed', n: 'needs-response', d: 'declined' } as const;
const initialsOf = (name: string) =>
  name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** The six-week grid starting `from`, which the fixtures keep on a window boundary from VIEWER_TODAY. */
export function fixtureGrid(key: TeamKey, from: string, { empty = false } = {}): TeamGrid {
  const spec = SPECS[key];
  const team = { groupId: spec.id, name: spec.name, campus: 'MNL' as const, timeZone: 'Asia/Manila' };
  const past = daysBetween(VIEWER_TODAY, from) < 0;
  const positions: GridPosition[] = spec.positions.map((name, r) => ({
    locationId: spec.id * 100 + r,
    name,
    scheduleIds: spec.services.map((_, s) => spec.id * 10 + s + 1),
  }));
  const eve = Boolean(spec.christmasEve) && from === VIEWER_TODAY;
  const days: { date: string; services: { label: string; start: string; service: string; scheduleId: number }[] }[] = [];
  for (let k = 0; k < 6; k += 1) {
    const date = addIsoDays(from, k * 7);
    if (eve && k === 1) days.push({ date: addIsoDays(VIEWER_TODAY, 4), services: [{ label: '7:00 PM', start: '19:00', service: 'Christmas Eve', scheduleId: spec.id * 10 + 9 }] });
    days.push({ date, services: spec.services.map((s, i) => ({ ...s, scheduleId: spec.id * 10 + i + 1 })) });
  }
  let attendance = spec.id * 10_000;
  const occurrences: GridOccurrence[] = empty
    ? []
    : days.flatMap((day) =>
        day.services.map((s) => {
          const cells = positions.map((p) => {
            const occupants: GridOccupant[] = occupantsOf(key, day.date, s.label, p.name, past).map(([name, mark]) => ({
              attendanceId: ++attendance,
              personId: personIdOf(name),
              name,
              status: STATUS[mark],
              declineReasonId: null,
              initials: initialsOf(name),
              hasPhoto: name in PHOTO,
            }));
            return { locationId: p.locationId, occupants, gap: !occupants.some((o) => o.status !== 'declined') };
          });
          return {
            key: `${s.scheduleId}:${day.date}`,
            scheduleId: s.scheduleId,
            service: s.service,
            date: day.date,
            startTime: s.start,
            endTime: null,
            timeZone: 'Asia/Manila',
            cells,
            gapCount: cells.filter((c) => c.gap).length,
          };
        }),
      );
  return { team, from, to: addIsoDays(from, WINDOW - 1), positions, occurrences, unsupportedSchedules: [], degraded: [] };
}

export type FixtureGridMode = 'ready' | 'loading' | 'empty' | 'error';

const KEY_OF = (groupId: number): TeamKey => (Object.keys(SPECS) as TeamKey[]).find((k) => SPECS[k].id === groupId) ?? 'production';

/** Fixture reads. `error` fails the first read only, so Try again recovers. `empty` is the one empty window. */
export function fixtureLoaders(mode: FixtureGridMode = 'ready'): ViewerLoaders {
  let failures = mode === 'error' ? 1 : 0;
  return {
    grid: ({ groupId, from }): Promise<LeaderReadResult<TeamGrid>> => {
      if (mode === 'loading') return new Promise(() => undefined);
      if (failures > 0) {
        failures -= 1;
        return Promise.resolve({ ok: false, kind: 'read-failed', error: 'Could not read the roster.' });
      }
      return Promise.resolve({ ok: true, data: fixtureGrid(KEY_OF(groupId), from, { empty: mode === 'empty' }) });
    },
  };
}
