import 'server-only';

import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { addIsoDays, campusTimeZone, campusToday } from '@/lib/v3/roster/rosterModel';
import { getMyAssignments } from '@/server-actions/v3/roster/rosterActions';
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

/**
 * Reads the signed-in person's roster from the start of this month for a year, on their home
 * campus clock. getMyAssignments re-checks who is signed in and only returns their own attendances.
 */
export async function loadRoster(user: AuthUser, now: Date = new Date()): Promise<LoadedRoster> {
  const campus = runsheetHomeCampus(user);
  const today = campusToday(campus, now);
  const first = monthOf(today);
  const last = addMonths(first, ROSTER_MONTHS);
  const from = `${first}-01`;
  const to = addIsoDays(`${addMonths(last, 1)}-01`, -1);
  const result = await getMyAssignments({ from, to });
  const loadedAt = new Intl.DateTimeFormat('en-US', {
    timeZone: campusTimeZone(campus),
    hour: 'numeric',
    minute: '2-digit',
  }).format(now);
  return {
    today,
    campus,
    campusName: campus ? CAMPUS_NAMES[campus] : '',
    data: result.success ? { state: 'ready', assignments: result.assignments } : { state: 'error' },
    months: { first, last },
    loadedAt,
    version: now.toISOString(),
  };
}
