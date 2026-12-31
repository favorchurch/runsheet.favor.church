/**
 * View rules for the leader Roster views (R3c): which dates show, how a date's services sit side by
 * side, what a member's day holds and the words for states. Pure: dates are campus-local
 * `YYYY-MM-DD` strings, so the browser's time zone never moves a service.
 */
import type {
  GridCell,
  GridOccupant,
  GridOccurrence,
  GridPosition,
  LeaderTeam,
  PickerResult,
  TeamGrid,
} from '@/lib/v3/roster/leader/leaderTypes';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { addIsoDays, type AssignmentStatus, type MyAssignment } from '@/lib/v3/roster/rosterModel';
import { setUpLabel, type SetUpNamed } from '@/lib/v3/roster/setUpTimes';
import { clockLabel, dateParts, startLabel } from '../model';
import { isLeaving, savingOf, type ShownOccupant } from './saves/gridOps';

/** Past keeps four weeks of history. */
export const PAST_DAYS = 28;
/** The date menu offers services up to twelve weeks ahead. */
export const AHEAD_DAYS = 84;
/** From the chosen date the views show six weeks. */
export const SPAN_DAYS = 42;

/** The one window the grid is read for: history, the dates on offer and six weeks past the last of them. */
export function gridWindow(today: string): { from: string; to: string } {
  return { from: addIsoDays(today, -PAST_DAYS), to: addIsoDays(today, AHEAD_DAYS + SPAN_DAYS - 1) };
}

/** Rock's states in the leader's words. */
export const LEADER_STATUS: Record<AssignmentStatus, string> = {
  confirmed: 'Accepted',
  'needs-response': 'Pending',
  declined: 'Declined',
};

/** "Sun 20 Dec" */
export function dayLabel(date: string): string {
  const p = dateParts(date);
  return `${p.weekdayShort} ${p.day} ${p.monthShort}`;
}

/** "20 Dec". The menu spans twelve weeks, so a day and month never repeat in it. */
export function dateOption(date: string): string {
  const p = dateParts(date);
  return `${p.day} ${p.monthShort}`;
}

/** "9AM", "Ingress" for a set-up time, or the service name when Rock holds no time for it. */
export function timeLabel(occurrence: SetUpNamed & Pick<GridOccurrence, 'startTime'>): string {
  return setUpLabel(occurrence) ?? (occurrence.startTime ? clockLabel(occurrence.startTime) : occurrence.service);
}

/** The line under a column's time: "MNL Crowne · 1 gap". An ingress or egress is named above, so only the note. */
export function columnNote(occurrence: SetUpNamed, note: string): string {
  return setUpLabel(occurrence) ? note : `${occurrence.service} · ${note}`;
}

/** "MNL Crowne 9AM", as read out in one breath. An ingress or egress is the word alone. */
export function spokenService(occurrence: SetUpNamed & Pick<GridOccurrence, 'startTime'>): string {
  const time = startLabel(occurrence);
  return setUpLabel(occurrence) ?? (time ? `${occurrence.service} ${time}` : occurrence.service);
}

/** Someone who said no is listed after everyone who serves or may serve. The order is otherwise Rock's. */
export function declinedLast<T extends Pick<GridOccupant, 'status'>>(people: readonly T[]): T[] {
  return [...people.filter((p) => p.status !== 'declined'), ...people.filter((p) => p.status === 'declined')];
}

/** "3 gaps", "1 gap" or "All filled". */
export function gapNote(count: number): string {
  if (count === 0) return 'All filled';
  return `${count} ${count === 1 ? 'gap' : 'gaps'}`;
}

/** The teams a campus scopes. A team with no campus shows under every campus. */
export function campusTeams(teams: LeaderTeam[], campus: RunsheetCampusCode | null): LeaderTeam[] {
  return teams.filter((t) => campus === null || t.campus === campus || t.campus === null);
}

/**
 * Personal assignments for the chosen campus. An assignment on a campus the leader leads nothing
 * on, or with no campus, stays listed under every campus, so nothing becomes unreachable.
 */
export function campusAssignments(
  assignments: MyAssignment[],
  campus: RunsheetCampusCode | null,
  campuses: RunsheetCampusCode[],
): MyAssignment[] {
  if (campus === null || campuses.length < 2) return assignments;
  return assignments.filter((a) => a.campus === campus || a.campus === null || !campuses.includes(a.campus));
}

/** Every date the team runs a service in the grid, in order. */
export function serviceDates(grid: Pick<TeamGrid, 'occurrences'>): string[] {
  return [...new Set(grid.occurrences.map((o) => o.date))].sort();
}

/** The dates the date menu offers: today on, up to AHEAD_DAYS ahead. */
export function startOptions(dates: string[], today: string): string[] {
  const last = addIsoDays(today, AHEAD_DAYS);
  return dates.filter((d) => d >= today && d <= last);
}

/** The chosen start date, or the first upcoming one when it is no longer offered. */
export function startDate(options: string[], chosen: string | null | undefined): string | null {
  if (chosen && options.includes(chosen)) return chosen;
  return options[0] ?? null;
}

export interface ShownDate {
  date: string;
  /** Before today: muted and read-only. */
  past: boolean;
}

/**
 * The dates a view shows: with Past, the history before today, then six weeks from the start date.
 * Dates between today and the start date stay hidden.
 */
export function shownDates(dates: string[], today: string, start: string | null, past: boolean): ShownDate[] {
  const history = past ? dates.filter((d) => d < today).map((date) => ({ date, past: true })) : [];
  if (!start) return history;
  const end = addIsoDays(start, SPAN_DAYS - 1);
  return [...history, ...dates.filter((d) => d >= start && d <= end).map((date) => ({ date, past: false }))];
}

export interface DateGroup extends ShownDate {
  /** That date's services side by side, each with its own time, name and gaps. */
  occurrences: GridOccurrence[];
}

export function dateGroups(grid: Pick<TeamGrid, 'occurrences'>, shown: ShownDate[]): DateGroup[] {
  return shown.map((s) => ({ ...s, occurrences: grid.occurrences.filter((o) => o.date === s.date) }));
}

/** The position's cell at a service, or null when the position is not rostered for that service. */
export function cellAt(occurrence: GridOccurrence, locationId: number): GridCell | null {
  return occurrence.cells.find((c) => c.locationId === locationId) ?? null;
}

/** Declined and staying so: a name on its way to another state keeps its look until Rock answers. */
export const isMuted = (o: GridOccupant): boolean => o.status === 'declined' && !savingOf(o);

/** Nobody serves here and nobody is on the way in or out: empty, or everyone in it declined. */
export const readsOpen = (cell: Pick<GridCell, 'gap' | 'occupants'>): boolean => cell.gap && cell.occupants.every(isMuted);

/** The accessible name of a Team grid cell. One still on its way to Rock says so, as its tag does. */
export function cellName(position: GridPosition, occurrence: GridOccurrence, cell: GridCell): string {
  const people = declinedLast(cell.occupants).map(
    (o) => `${o.name}, ${savingOf(o) ? (isLeaving(o) ? 'Saving, leaving' : 'Saving') : LEADER_STATUS[o.status]}`,
  );
  return `${cellNameStart(position, occurrence)}${[...(readsOpen(cell) ? ['Open'] : []), ...people].join('; ')}`;
}

/** How a cell's name starts, whoever is in it: focus finds the cell again by this. */
export function cellNameStart(position: Pick<GridPosition, 'name'>, occurrence: GridOccurrence): string {
  return `Edit ${position.name}, ${dayLabel(occurrence.date)}, ${spokenService(occurrence)}, `;
}

/** How a Member schedule duty's name starts, whatever its status. */
export function dutyNameStart(position: Pick<GridPosition, 'name'>, occurrence: GridOccurrence): string {
  return `${position.name}, ${spokenService(occurrence)}, `;
}

export interface Duty {
  occurrence: GridOccurrence;
  position: GridPosition;
  occupant: GridOccupant;
}

/**
 * One person's duties on a date: role first, then service and time. Simultaneous duties all stay,
 * in the grid's service order (the read sorts by date, start time, then schedule), then position order.
 */
export function memberDuties(grid: Pick<TeamGrid, 'occurrences' | 'positions'>, personId: number, date: string): Duty[] {
  const duties: Duty[] = [];
  for (const occurrence of grid.occurrences) {
    if (occurrence.date !== date) continue;
    for (const position of grid.positions) {
      const cell = cellAt(occurrence, position.locationId);
      for (const occupant of cell?.occupants ?? []) {
        if (occupant.personId === personId) duties.push({ occurrence, position, occupant });
      }
    }
  }
  return duties;
}

/** What the leader screens know about one person's picture. */
export interface PhotoHint {
  initials?: string;
  hasPhoto?: boolean;
  /** Set for someone not read from the team grid: the picker's route answers for them. */
  photoPlace?: 'picker';
}

/** The picture fields of a person, for passing them on without the rest. */
export const photoHint = ({ initials, hasPhoto, photoPlace }: PhotoHint): PhotoHint => ({ initials, hasPhoto, photoPlace });

export interface RosterPerson extends PhotoHint {
  personId: number;
  name: string;
}

/**
 * Who Member schedule can show: team members in their order, then anyone else scheduled in the
 * grid (guests) by name. Each person once.
 */
export function rosterPeople(grid: Pick<TeamGrid, 'occurrences'> | null, members: RosterPerson[]): RosterPerson[] {
  const scheduled: ShownOccupant[] = (grid?.occurrences ?? []).flatMap((o) => o.cells.flatMap((c) => c.occupants));
  // Someone on the team grid takes their picture from it.
  const onGrid = new Map(scheduled.filter((p) => !p.photoPlace).map((p) => [p.personId, p]));
  const seen = new Set<number>();
  const out: RosterPerson[] = [];
  for (const m of members) {
    if (seen.has(m.personId)) continue;
    seen.add(m.personId);
    const there = onGrid.get(m.personId);
    out.push(there ? { ...m, ...photoHint(there) } : m);
  }
  const guests: RosterPerson[] = [];
  for (const p of scheduled) {
    if (p.personId === null || seen.has(p.personId)) continue;
    seen.add(p.personId);
    guests.push({ personId: p.personId, name: p.name, ...photoHint(onGrid.get(p.personId) ?? p) });
  }
  return [...out, ...guests.sort((a, b) => a.name.localeCompare(b.name))];
}

/** The service and position a picker read for a date is anchored on: the date's first rostered cell. */
export function anchorFor(grid: Pick<TeamGrid, 'occurrences'>, date: string): { scheduleId: number; locationId: number } | null {
  for (const o of grid.occurrences) {
    if (o.date !== date || o.cells.length === 0) continue;
    return { scheduleId: o.scheduleId, locationId: o.cells[0].locationId };
  }
  return null;
}

/** Team members from a picker read: its team-member candidates, in its order. */
export function teamMembers(result: Pick<PickerResult, 'candidates'>): RosterPerson[] {
  return result.candidates
    .filter((c) => c.source === 'team-member')
    .map((c) => ({ personId: c.personId, name: c.name, initials: c.initials, hasPhoto: c.hasPhoto, photoPlace: 'picker' }));
}

/** Whether a picker read holds a blackout for this person. */
export function blackedOut(result: Pick<PickerResult, 'candidates'>, personId: number): boolean {
  return result.candidates.some((c) => c.personId === personId && c.blackout !== null);
}
