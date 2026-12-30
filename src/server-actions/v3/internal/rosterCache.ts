import 'server-only';

import { revalidateTag, unstable_cache } from 'next/cache';
import { cache } from 'react';
import { callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';
import { serverLog } from '@/lib/serverLog';
import { fetchRosterDay, fetchRosterOccupants, type RosterDayOccupant } from '@/server-actions/internal/rockRosterQueries';
import { assembleRosterAssignments } from '@/server-actions/internal/rosterAssignments';
import type { RockRosterAssignmentsResult } from '@/server-actions/rockGetRosterAssignments';
import type { AllowedChannelAccess } from './planCache';

const log = serverLog('v3RosterCache');

/** How old the names on an opened runsheet may be (issue 644). */
export const ROSTER_CACHE_SECONDS = 30;

/** The tags rockFetch purges on every write to these, so a roster change made in this app shows at once. */
export const ROSTER_CACHE_TAGS = ['rock:attendances', 'rock:attendanceoccurrences'];

interface RosterDay {
  /** When reading Rock began (epoch ms). */
  readAt: number;
  occupants: RosterDayOccupant[];
}

async function loadRosterDay(isoDate: string): Promise<RosterDay> {
  const readAt = Date.now();
  return { readAt, occupants: await fetchRosterDay(isoDate) };
}

/**
 * The roster of one date, from the Next.js data cache. Next hands out an entry past its time once more
 * while it reads a new one behind it, so after a quiet hour the names would be an hour old. The entry's own
 * age decides instead: past the limit, this waits for that new read. One page render that opens several
 * services of the date reads it once (React's cache).
 */
const readRosterDay = cache(async (isoDate: string): Promise<RosterDay> => {
  let reading: Promise<RosterDay> | undefined;
  const day = await unstable_cache((date: string) => (reading = loadRosterDay(date)), ['v3-roster-day'], {
    tags: ROSTER_CACHE_TAGS,
    revalidate: ROSTER_CACHE_SECONDS,
  })(isoDate);
  if (Date.now() - day.readAt <= ROSTER_CACHE_SECONDS * 1000) return day;
  return reading ?? loadRosterDay(isoDate);
});

/**
 * The roster roles of a runsheet as getServicePlan shows them, at most 30 seconds old. The entry holds every
 * service of the date, so it is read only after the caller's access to this channel was decided, which the
 * `access` argument requires, and only the people of this runsheet's own service leave it. Whatever writes to
 * the roster, or decides on a write, never reads this: it goes straight to Rock.
 */
export function readSharedRosterAssignments(channelName: string, _access: AllowedChannelAccess): Promise<RockRosterAssignmentsResult> {
  if (callerWantsFreshReads()) return assembleRosterAssignments(channelName, fetchRosterOccupants);
  return assembleRosterAssignments(channelName, async ({ scheduleId, isoDate, locationIds }) =>
    (await readRosterDay(isoDate)).occupants.filter((o) => o.scheduleId === scheduleId && locationIds.includes(o.locationId)),
  );
}

/** For a roster write that failed on the way: Rock may hold it, and rockFetch purges only after an answer. */
export function invalidateRosterCache(): void {
  for (const tag of ROSTER_CACHE_TAGS) {
    try {
      revalidateTag(tag);
    } catch (error) {
      log.warn('Could not invalidate the roster cache:', error instanceof Error ? error.message : error);
    }
  }
}
