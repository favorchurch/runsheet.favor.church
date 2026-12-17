/**
 * The pure rules behind the leader roster reads: who leads, what a cell shows,
 * what a gap is, and when a candidate is unavailable or conflicted.
 */
import { CAPTAIN_ROLE_ID, GROUP_TYPE_23_LEADER_ROLE_IDS } from '@/lib/runsheetAccessPolicy';
import { ROCK_CAMPUS_CODES } from '@/lib/rosterAccess';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { CAMPUS_MINISTRY_TEAM_ROOT_IDS } from '@/lib/runsheetAccessRoots';
import {
  assignmentStatus,
  isoDatePart,
  rangeError,
  type AssignmentStatus,
  type AttendanceFlags,
} from '@/lib/v3/roster/rosterModel';
import type { GridCell, GridOccupant, PickerBlackout, PickerConflict } from '@/lib/v3/roster/leader/leaderTypes';

/** The GroupType of a serving team. Leadership is read from membership in a group of this type only. */
export const SERVING_TEAM_GROUP_TYPE_ID = 23;

/**
 * Role ids that make a Ministry Team member a leader. Rock's IsLeader flag is
 * authoritative; the fallback list is used only when the lookup gave nothing.
 * Captain is never a leader (Rico, 2026-12-16), whichever list it arrives in.
 */
export function leaderRoleIds(lookup: readonly { Id?: unknown; IsLeader?: unknown }[] | null | undefined): {
  roleIds: Set<number>;
  usedFallback: boolean;
} {
  const fromRock = (lookup || [])
    .filter((role) => role?.IsLeader === true || String(role?.IsLeader).toLowerCase() === 'true')
    .map((role) => Number(role.Id))
    .filter((id) => Number.isInteger(id) && id > 0);
  const usedFallback = fromRock.length === 0;
  const ids = usedFallback ? [...GROUP_TYPE_23_LEADER_ROLE_IDS] : fromRock;
  return { roleIds: new Set(ids.filter((id) => id !== CAPTAIN_ROLE_ID)), usedFallback };
}

/** The group ids a person leads: an active membership of a serving team in a leader role. */
export function ledGroupIds(
  memberships: readonly { GroupId?: unknown; GroupRoleId?: unknown; GroupTypeId?: unknown }[],
  roleIds: ReadonlySet<number>,
): number[] {
  const ids = new Set<number>();
  for (const m of memberships) {
    if (Number(m?.GroupTypeId) !== SERVING_TEAM_GROUP_TYPE_ID) continue;
    if (!roleIds.has(Number(m.GroupRoleId))) continue;
    const groupId = Number(m.GroupId);
    if (Number.isInteger(groupId) && groupId > 0) ids.add(groupId);
  }
  return [...ids];
}

/** A Rock Campus id as a campus code, or null. */
export function campusFromRockId(campusId: unknown): RunsheetCampusCode | null {
  return campusId == null ? null : ROCK_CAMPUS_CODES[Number(campusId)] ?? null;
}

/** The campus whose ministry-team root is this group id, if it is one. */
export function campusOfMinistryRoot(groupId: number): RunsheetCampusCode | null {
  return CAMPUS_MINISTRY_TEAM_ROOT_IDS[groupId] ?? null;
}

/**
 * Whether an attendance row is an assignment, and its state. Rock's
 * ScheduledPersonRemove leaves the row with both flags false and RSVP Unknown,
 * which is not an assignment, so it never fills a cell. A decline is an
 * assignment in the declined state.
 */
export function cellStatus(row: AttendanceFlags): AssignmentStatus | null {
  return assignmentStatus(row);
}

/** A gap is an empty cell or one where everyone declined. No capacity is assumed. */
export function isGap(occupants: readonly { status: AssignmentStatus }[]): boolean {
  return occupants.every((o) => o.status === 'declined');
}

const STATUS_RANK: Record<AssignmentStatus, number> = { declined: 0, 'needs-response': 1, confirmed: 2 };

/**
 * One occupant per person in a cell. A person can hold several rows (a decline
 * followed by a new request, or duplicate occurrences Rock keeps for the same
 * slot). A live row beats a declined one, then the newest row wins.
 */
export function dedupeOccupants(occupants: readonly GridOccupant[]): GridOccupant[] {
  const byPerson = new Map<number, GridOccupant>();
  const loose: GridOccupant[] = [];
  for (const occupant of occupants) {
    if (occupant.personId === null) {
      loose.push(occupant);
      continue;
    }
    const kept = byPerson.get(occupant.personId);
    const better =
      !kept ||
      STATUS_RANK[occupant.status] > STATUS_RANK[kept.status] ||
      (STATUS_RANK[occupant.status] === STATUS_RANK[kept.status] && occupant.attendanceId > kept.attendanceId);
    if (better) byPerson.set(occupant.personId, occupant);
  }
  return [...byPerson.values(), ...loose].sort(
    (a, b) => a.name.localeCompare(b.name) || a.attendanceId - b.attendanceId,
  );
}

export function buildCell(locationId: number, occupants: readonly GridOccupant[]): GridCell {
  const people = dedupeOccupants(occupants);
  return { locationId, occupants: people, gap: isGap(people) };
}

/** `Nick Last`, falling back to the first name. Empty when Rock holds neither. */
export function personName(row: { NickName?: unknown; FirstName?: unknown; LastName?: unknown }): string {
  const first = String(row.NickName || row.FirstName || '').trim();
  return [first, String(row.LastName || '').trim()].filter(Boolean).join(' ');
}

export const UNKNOWN_PERSON = 'Name unavailable';

/** Every search word appears in the name. Case and spacing are ignored. */
export function nameMatches(name: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = name.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A `YYYY-MM-DD` that is a real calendar date. Unlike rangeError, it never throws on month 13. */
export function isRealIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** The error for a requested `[from, to]` window, or null. */
export function windowError(from: string, to: string): string | null {
  if (!isRealIsoDate(from) || !isRealIsoDate(to)) return 'Dates must be real YYYY-MM-DD calendar dates.';
  return rangeError(from, to);
}

/** A picker search term: trimmed, single-spaced, at most `max` characters. */
export function normalizeQuery(query: unknown, max = 60): string {
  return (typeof query === 'string' ? query : '').trim().replace(/\s+/g, ' ').slice(0, max);
}

export interface ExclusionRow {
  PersonAliasId?: unknown;
  StartDate?: unknown;
  EndDate?: unknown;
  Title?: unknown;
  GroupId?: unknown;
}

export const BLACKOUT_FALLBACK_REASON = 'Unavailable';

/**
 * The blackout (Rock scheduler unavailability) covering a date for a person's
 * aliases, or null. An exclusion limited to another group does not apply to
 * this team. An open end date counts as the start date only.
 */
export function blackoutOn(
  exclusions: readonly ExclusionRow[],
  aliasIds: ReadonlySet<number>,
  date: string,
  groupId: number,
): PickerBlackout | null {
  const hits = exclusions
    .filter((e) => aliasIds.has(Number(e.PersonAliasId)))
    .filter((e) => e.GroupId == null || Number(e.GroupId) === groupId)
    .map((e) => ({ start: isoDatePart(e.StartDate), end: isoDatePart(e.EndDate), title: String(e.Title || '').trim() }))
    .filter((e) => e.start !== null && e.start <= date && date <= (e.end ?? e.start))
    .sort((a, b) => (a.start as string).localeCompare(b.start as string));
  if (hits.length === 0) return null;
  return { reason: hits.find((h) => h.title)?.title || BLACKOUT_FALLBACK_REASON };
}

/** The zone's UTC offset in minutes at local noon of `date`. */
function zoneOffsetMinutes(date: string, timeZone: string): number {
  const noon = new Date(`${date}T12:00:00Z`);
  const label =
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
      .formatToParts(noon)
      .find((part) => part.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /^GMT(?:([+-])(\d{1,2})(?::(\d{2}))?)?$/.exec(label);
  if (!m || !m[1]) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0));
}

/** A campus-local date and `HH:MM` as absolute minutes, so services in different zones compare. */
export function absoluteMinutes(date: string, time: string, timeZone: string): number {
  const [h, m] = time.split(':').map(Number);
  const [y, mo, d] = date.split('-').map(Number);
  return Date.UTC(y, mo - 1, d, h, m) / 60000 - zoneOffsetMinutes(date, timeZone);
}

export interface ServiceWindow {
  scheduleId: number | null;
  date: string;
  startTime: string | null;
  endTime: string | null;
  timeZone: string;
}

/** Start and end in absolute minutes. A service without an end lasts one minute. Null without a start. */
function windowOf(w: ServiceWindow): [number, number] | null {
  if (!w.startTime) return null;
  const start = absoluteMinutes(w.date, w.startTime, w.timeZone);
  let end = w.endTime ? absoluteMinutes(w.date, w.endTime, w.timeZone) : start;
  // A service that ends after midnight has an end clock earlier than its start clock.
  if (end < start) end += 24 * 60;
  return [start, Math.max(end, start + 1)];
}

/**
 * Two services clash when they are the same schedule on the same date, or their
 * clocks overlap. A service with no start time can only clash by being the same schedule.
 */
export function servicesClash(a: ServiceWindow, b: ServiceWindow): { clash: boolean; sameService: boolean } {
  const sameService = a.scheduleId !== null && a.scheduleId === b.scheduleId && a.date === b.date;
  if (sameService) return { clash: true, sameService: true };
  const wa = windowOf(a);
  const wb = windowOf(b);
  if (!wa || !wb) return { clash: false, sameService: false };
  return { clash: wa[0] < wb[1] && wb[0] < wa[1], sameService: false };
}

export function compareConflicts(a: PickerConflict, b: PickerConflict): number {
  return (
    Number(b.sameService) - Number(a.sameService) ||
    (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99') ||
    a.attendanceId - b.attendanceId
  );
}
