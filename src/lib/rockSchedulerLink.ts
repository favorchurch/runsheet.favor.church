/**
 * Links from a runsheet into Rock's Group Scheduler (page 552, route `/GroupScheduler/{GroupId}`).
 *
 * Checked against production Rock on 2026-12-16 by opening each form signed in:
 * - `/GroupScheduler/{groupId}?ScheduleIds={id}` lands on that team with the service time chosen.
 * - `LocationIds={a,b}` narrows it to the role's slots (a role is a Location on the team group).
 * - `/GroupScheduler?GroupIds={a,b}&ScheduleIds={id}` shows several teams at once.
 * - Rock has no URL parameter for the date. The page always shows the next ten weeks as one column
 *   per Sunday, so a link lands on the service time and the person picks the date column.
 */

export interface SchedulerLinkTarget {
  /** Rock Schedule id of the service (a weekly schedule, or a one-off dated one). */
  scheduleId: number;
  /** Team groups to show. One group uses the team's own page, several use the multi-team page. */
  groupIds: readonly number[];
  /** Role slots (Rock Location ids) to narrow a single team's page to. */
  locationIds?: readonly number[];
}

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/**
 * The web address of a Rock host, taken from the REST base URL the app already uses
 * (e.g. `https://rock-preview.favor.church/api` gives `https://rock-preview.favor.church`), so a
 * preview deployment links to preview Rock. Null when it is missing or not an http(s) URL.
 */
export function rockWebOrigin(apiUrl: string | null | undefined): string | null {
  if (!apiUrl) return null;
  try {
    const url = new URL(apiUrl.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

/** Null when there is no schedule or no valid team, so the caller shows no link. */
export function groupSchedulerUrl(origin: string | null | undefined, target: SchedulerLinkTarget): string | null {
  if (!origin || !isId(target.scheduleId)) return null;
  const groupIds = [...new Set(target.groupIds.filter(isId))];
  if (groupIds.length === 0) return null;

  const schedule = `ScheduleIds=${target.scheduleId}`;
  if (groupIds.length > 1) return `${origin}/GroupScheduler?GroupIds=${groupIds.join(',')}&${schedule}`;

  const locationIds = [...new Set((target.locationIds ?? []).filter(isId))];
  const location = locationIds.length > 0 ? `&LocationIds=${locationIds.join(',')}` : '';
  return `${origin}/GroupScheduler/${groupIds[0]}?${schedule}${location}`;
}
