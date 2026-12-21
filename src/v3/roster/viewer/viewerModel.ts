/**
 * View rules for the read-only Team grid (#335): the six-week window and its label, which team a
 * viewer lands on, how teams are grouped in the Team select and the words for a cell. Pure: dates
 * are campus-local `YYYY-MM-DD` strings, so the browser's time zone never moves a service.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { GridOccupant } from '@/lib/v3/roster/leader/leaderTypes';
import { addIsoDays } from '@/lib/v3/roster/rosterModel';
import type { ViewerScope, ViewerTeam } from '@/lib/v3/roster/viewer/viewerTypes';
import { dateOption } from '../leader/leaderModel';
import { CAMPUS_NAMES, type MyAssignment } from '../model';

/** One page of the pager: six weeks. */
export const WINDOW_DAYS = 42;
/** The window label runs from the first day to the first day of the last week. */
const LABEL_SPAN_DAYS = 35;

/** The first day of the window `offset` windows from today. */
export function windowStart(today: string, offset: number): string {
  return addIsoDays(today, offset * WINDOW_DAYS);
}

/** The last day the read covers. */
export function windowEnd(from: string): string {
  return addIsoDays(from, WINDOW_DAYS - 1);
}

/** "20 Dec – 24 Jan" */
export function windowLabel(from: string): string {
  return `${dateOption(from)} – ${dateOption(addIsoDays(from, LABEL_SPAN_DAYS))}`;
}

/** The empty window's second line. */
export function emptyWindowNote(teamName: string, from: string): string {
  return `${teamName} has nothing scheduled in Rock from ${dateOption(from)} to ${dateOption(addIsoDays(from, LABEL_SPAN_DAYS))}.`;
}

/** "3 open" or "All filled". */
export function openNote(count: number): string {
  return count === 0 ? 'All filled' : `${count} open`;
}

const byName = (a: ViewerTeam, b: ViewerTeam) => a.name.localeCompare(b.name) || a.groupId - b.groupId;

/** The teams a campus scopes. A team with no campus shows under every campus, as for leaders. */
export function teamsOnCampus(teams: ViewerTeam[], campus: RunsheetCampusCode | null): ViewerTeam[] {
  return teams.filter((t) => campus === null || t.campus === campus || t.campus === null);
}

/** The team a viewer lands on among `teams`: their own teams first, then by name. */
export function defaultTeam(teams: ViewerTeam[]): ViewerTeam | null {
  const own = teams.filter((t) => t.via === 'member');
  return [...(own.length ? own : teams)].sort(byName)[0] ?? null;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The team of the first upcoming, not declined assignment that is on one of the viewer's teams. */
export function nextAssignmentTeam(teams: ViewerTeam[], assignments: MyAssignment[], today: string): ViewerTeam | null {
  const upcoming = assignments
    .filter((a) => a.date >= today && a.status !== 'declined')
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? ''));
  for (const a of upcoming) {
    const named = teams.filter((t) => same(t.name, a.team));
    const team = named.find((t) => t.campus === a.campus) ?? named[0];
    if (team) return team;
  }
  return null;
}

/** The campus and team the Team grid opens on, or null when the viewer reads no team. */
export function landing(
  scope: ViewerScope,
  assignments: MyAssignment[],
  today: string,
  home: RunsheetCampusCode | null | undefined,
): { campus: RunsheetCampusCode | null; groupId: number } | null {
  const next = nextAssignmentTeam(scope.teams, assignments, today);
  if (next) return { campus: next.campus, groupId: next.groupId };
  const campus = home && scope.campuses.includes(home) ? home : (scope.campuses[0] ?? null);
  const team = defaultTeam(teamsOnCampus(scope.teams, campus));
  return team ? { campus, groupId: team.groupId } : null;
}

export interface TeamGroup {
  /** The optgroup label, or null for teams listed without one. */
  label: string | null;
  teams: ViewerTeam[];
}

/**
 * How the Team select lists teams. Staff read every team at their campus, so they get one optgroup
 * per campus ("Manila teams"). Everyone else gets a flat list.
 */
export function teamGroups(teams: ViewerTeam[], staff: boolean): TeamGroup[] {
  const sorted = [...teams].sort(byName);
  if (!staff) return [{ label: null, teams: sorted }];
  const campuses = [...new Set(sorted.map((t) => t.campus))].sort((a, b) => (a ?? '~').localeCompare(b ?? '~'));
  return campuses.map((campus) => ({
    label: campus ? `${CAMPUS_NAMES[campus]} teams` : 'Other teams',
    teams: sorted.filter((t) => t.campus === campus),
  }));
}

/** Whether a grid entry is the signed-in viewer. */
export function isYou(occupant: Pick<GridOccupant, 'personId'>, viewerId: number): boolean {
  return occupant.personId !== null && occupant.personId === viewerId;
}
