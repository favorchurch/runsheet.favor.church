import 'server-only';

import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { LeaderReadResult, LeaderScope } from '@/lib/v3/roster/leader/leaderTypes';
import type { ViewerScope } from '@/lib/v3/roster/viewer/viewerTypes';
import { addIsoDays, campusTimeZone, campusToday } from '@/lib/v3/roster/rosterModel';
import { getLeaderScope } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { getMyAssignments } from '@/server-actions/v3/roster/rosterActions';
import { getViewerScope } from '@/server-actions/v3/roster/viewer/viewerReadActions';
import type { AuthUser } from '@/types/AuthUser';
import { addMonths, CAMPUS_NAMES, monthOf } from './model';
import type { RosterData } from './RosterScreen';

/** Roster months a person can page through: this month and the next twelve. */
export const ROSTER_MONTHS = 12;

export interface LoadedRoster {
  /** Campus-local today. */
  today: string;
  campus: RunsheetCampusCode | null;
  campusName: string;
  data: RosterData;
  months: { first: string; last: string };
  /** "9:46 AM" on the campus clock, for the offline strip. */
  loadedAt: string;
  /** Changes on every read, so a refresh replaces the client's copy. */
  version: string;
}

/** Everything about a roster read that needs no read: the page header and the shape of the screen. */
export type RosterFrame = Omit<LoadedRoster, 'data'>;

/**
 * The campus-local facts of a roster read, from the signed-in person and the clock alone. A page
 * renders its header from this at once and streams `loadRosterData` into its sections.
 */
export function rosterFrame(user: AuthUser, now: Date = new Date()): RosterFrame {
  const campus = runsheetHomeCampus(user);
  const today = campusToday(campus, now);
  const first = monthOf(today);
  const last = addMonths(first, ROSTER_MONTHS);
  const loadedAt = new Intl.DateTimeFormat('en-US', {
    timeZone: campusTimeZone(campus),
    hour: 'numeric',
    minute: '2-digit',
  }).format(now);
  return {
    today,
    campus,
    campusName: campus ? CAMPUS_NAMES[campus] : '',
    months: { first, last },
    loadedAt,
    version: now.toISOString(),
  };
}

/**
 * Reads the signed-in person's roster for the frame's months. getMyAssignments re-checks who is
 * signed in and only returns their own attendances.
 */
export async function loadRosterData({ months }: Pick<RosterFrame, 'months'>): Promise<RosterData> {
  const from = `${months.first}-01`;
  const to = addIsoDays(`${addMonths(months.last, 1)}-01`, -1);
  const result = await getMyAssignments({ from, to });
  return result.success ? { state: 'ready', assignments: result.assignments } : { state: 'error' };
}

/**
 * Reads the signed-in person's roster from the start of this month for a year, on their home
 * campus clock, and waits for all of it.
 */
export async function loadRoster(user: AuthUser, now: Date = new Date()): Promise<LoadedRoster> {
  const frame = rosterFrame(user, now);
  return { ...frame, data: await loadRosterData(frame) };
}

/**
 * Which teams the signed-in person leads, per campus, for the leader views. getLeaderScope reads
 * leadership from Rock for the signed-in person; Runsheet edit access never makes anyone a leader.
 * A failed read is null: the person sees My roster alone, as every volunteer does.
 */
export async function loadLeaderScope(): Promise<LeaderReadResult<LeaderScope> | null> {
  try {
    return await getLeaderScope();
  } catch {
    return null;
  }
}

/**
 * Which teams the signed-in person may read, for the read-only Team grid: their own teams in any
 * role and, for staff, every team at their campus. It grants no write. A failed read is null: the
 * person sees My roster alone. Leaders ignore it and keep the leader views.
 */
export async function loadViewerScope(): Promise<LeaderReadResult<ViewerScope> | null> {
  try {
    return await getViewerScope();
  } catch {
    return null;
  }
}
