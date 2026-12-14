import { htmlToPlainText } from '@/lib/richText';
import { computePlannedTimes } from '@/lib/v3/plan/timeline';
import type { PlanActivity, PlanKeyRole } from '@/lib/v3/plan/types';

export type TeamViewId = 'all' | 'platform' | 'band' | 'screens' | 'broadcast' | 'lighting' | 'audio';

export interface TeamView {
  id: TeamViewId;
  label: string;
  /** The runsheet column that holds this team's note (Rock attribute key). Platform reads people. */
  columnKey?: string;
}

/** SPEC "Views": All and the six team views, in this order. */
export const TEAM_VIEWS: readonly TeamView[] = [
  { id: 'all', label: 'All' },
  { id: 'platform', label: 'Platform' },
  { id: 'band', label: 'Band', columnKey: 'MAININSTRUMENT' },
  { id: 'screens', label: 'Screens', columnKey: 'LED WALL' },
  { id: 'broadcast', label: 'Broadcast', columnKey: 'OVERLAYBROADCAST' },
  { id: 'lighting', label: 'Lighting', columnKey: 'LIGHTING' },
  { id: 'audio', label: 'Audio', columnKey: 'AUDIO' },
];

export function teamView(id: TeamViewId): TeamView {
  return TEAM_VIEWS.find((view) => view.id === id) ?? TEAM_VIEWS[0];
}

/** "8:00 AM" from minutes past midnight (campus-local). Wraps past midnight. */
export function formatClock(minutes: number): string {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(total / 60);
  const mm = String(total % 60).padStart(2, '0');
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${h24 < 12 ? 'AM' : 'PM'}`;
}

export function formatDuration(minutes: number): string {
  return `${minutes} min`;
}

/** Everyone named on the activity, once each, in column order. */
export function peopleNames(activity: Pick<PlanActivity, 'people'>): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const cell of activity.people) {
    for (const name of cell.names) {
      const clean = name.trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        names.push(clean);
      }
    }
  }
  return names;
}

/** The note this team view reads on an activity, as plain text, or '' when there is none. */
export function teamNoteText(activity: Pick<PlanActivity, 'teamNotes'>, view: TeamView): string {
  if (!view.columnKey) return '';
  const key = view.columnKey.toUpperCase();
  const note = activity.teamNotes.find((n) => n.key.toUpperCase() === key);
  return note ? htmlToPlainText(note.value).trim() : '';
}

/**
 * Whether an activity has anything for the team view. All: always. Platform: someone is on it.
 * A team: its note is not empty. Activities without anything go quiet; none are hidden or moved.
 */
export function isRelevant(activity: Pick<PlanActivity, 'people' | 'teamNotes'>, view: TeamView): boolean {
  if (view.id === 'all') return true;
  if (view.id === 'platform') return peopleNames(activity).length > 0;
  return teamNoteText(activity, view) !== '';
}

export type CollapsedLine =
  | { kind: 'team'; label: string; text: string }
  | { kind: 'songs'; text: string }
  | { kind: 'detail'; text: string }
  | null;

/**
 * The one line under a collapsed activity (SPEC "Service workspace"): the selected team's note,
 * else the songs, else a detail preview. Quiet activities in a team view show no detail preview.
 */
export function collapsedLine(
  activity: Pick<PlanActivity, 'people' | 'teamNotes' | 'detail'>,
  view: TeamView,
  songTitles: readonly string[],
): CollapsedLine {
  const relevant = isRelevant(activity, view);
  if (view.columnKey && relevant) return { kind: 'team', label: view.label, text: teamNoteText(activity, view) };
  if (songTitles.length > 0) return { kind: 'songs', text: songTitles.join(' · ') };
  const detail = htmlToPlainText(activity.detail || '').replace(/\s+/g, ' ').trim();
  if (detail && relevant) return { kind: 'detail', text: detail };
  return null;
}

export function isRoleFilled(role: Pick<PlanKeyRole, 'value'>): boolean {
  return role.value.trim() !== '';
}

export type RosterLink = 'linked' | 'not-linked' | 'unavailable';

/**
 * How the key roles as a whole relate to Rock: unavailable when the roster read failed, linked when
 * any role comes from the Rock roster, otherwise typed on the runsheet.
 */
export function rosterLink(roles: readonly Pick<PlanKeyRole, 'state'>[]): RosterLink {
  if (roles.some((role) => role.state === 'unavailable')) return 'unavailable';
  if (roles.some((role) => role.state === 'linked')) return 'linked';
  return 'not-linked';
}

/** Re-walks planned times after a local structural change (move, add, delete, restore). */
export function retime(activities: readonly PlanActivity[], serviceStartMinutes: number): PlanActivity[] {
  const times = computePlannedTimes(activities, serviceStartMinutes);
  return activities.map((activity, index) => ({
    ...activity,
    plannedStartMinutes: times[index].plannedStartMinutes,
    plannedEndMinutes: times[index].plannedEndMinutes,
  }));
}

/** Swaps an activity with its neighbour; unchanged when it is already at that end. */
export function moveLocal<T extends { id: number }>(rows: readonly T[], itemId: number, direction: 'up' | 'down'): T[] {
  const index = rows.findIndex((row) => row.id === itemId);
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= rows.length) return [...rows];
  const next = [...rows];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Inserts a row after the given id (null: at the top; unknown id: at the end). */
export function insertAfter<T extends { id: number }>(rows: readonly T[], afterId: number | null, row: T): T[] {
  if (afterId === null) return [row, ...rows];
  const index = rows.findIndex((r) => r.id === afterId);
  const at = index < 0 ? rows.length : index + 1;
  return [...rows.slice(0, at), row, ...rows.slice(at)];
}

/** The id a new activity goes after to land at the end: the last row, or null on an empty runsheet. */
export function lastActivityId(rows: readonly { id: number }[]): number | null {
  return rows.length > 0 ? rows[rows.length - 1].id : null;
}

/** "214 KB" for preacher note files. */
export function formatFileSize(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
