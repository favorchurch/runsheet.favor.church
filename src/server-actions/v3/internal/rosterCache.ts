import 'server-only';

import { randomUUID } from 'node:crypto';
import { unstable_cache } from 'next/cache';
import { cache } from 'react';
import { callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';
import { ROSTER_MAX_AGE_SECONDS } from '@/lib/v3/plan/rosterAge';
import { fetchRosterDay, fetchRosterOccupants, type RosterDayOccupant } from '@/server-actions/internal/rockRosterQueries';
import { ROSTER_CACHE_TAGS } from '@/server-actions/internal/rosterTags';
import { assembleRosterAssignments } from '@/server-actions/internal/rosterAssignments';
import type { RockRosterAssignmentsResult } from '@/server-actions/rockGetRosterAssignments';
import type { AllowedChannelAccess } from './planCache';

/** How old an entry may be when it is handed out. What an opened runsheet does later: useCurrentRoster.ts. */
export const ROSTER_CACHE_SECONDS = ROSTER_MAX_AGE_SECONDS;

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
 * A random text that a roster write in this app replaces: rockFetch purges it with the rosters. It is part of
 * each roster's key, and is read before Rock is. Next dates an entry when it is stored, so a read that began
 * before a write and ended after its purge would otherwise be kept, with the names from before, as a new one.
 * It is stored under the mark it began with, where nobody looks after the write. One gap is left: Next stores a
 * new mark without waiting for it, so a mark that takes longer to store than that whole read and write stays.
 */
const readWriteMark = () => unstable_cache(async () => randomUUID(), ['v3-roster-mark'], { tags: ROSTER_CACHE_TAGS, revalidate: false })();

/**
 * The roster of one date, from the Next.js data cache. Next hands out an entry past its time once more
 * while it reads a new one behind it, so after a quiet hour the names would be an hour old. The entry's own
 * age decides instead: past the limit, this waits for that new read. One page render that opens several
 * services of the date reads it once (React's cache).
 */
const readRosterDay = cache(async (isoDate: string): Promise<RosterDay> => {
  let reading: Promise<RosterDay> | undefined;
  const mark = await readWriteMark();
  const day = await unstable_cache((date: string, _mark: string) => (reading = loadRosterDay(date)), ['v3-roster-day'], {
    tags: ROSTER_CACHE_TAGS,
    revalidate: ROSTER_CACHE_SECONDS,
  })(isoDate, mark);
  if (Date.now() - day.readAt <= ROSTER_CACHE_SECONDS * 1000) return day;
  return reading ?? loadRosterDay(isoDate);
});

/**
 * The roster roles of a runsheet as getServicePlan answers them. The entry they come from is at most 30 seconds
 * old then, and `readAt` says when Rock was read, since the browser can hold the answer longer. It holds every
 * service of the date, so it is read only after the caller's access to this channel was decided, which the
 * `access` argument requires, and only the people of this runsheet's own service leave it. Whatever writes to
 * the roster, or decides on a write, never reads this: it goes straight to Rock.
 */
export async function readSharedRosterAssignments(
  channelName: string,
  _access: AllowedChannelAccess,
): Promise<RockRosterAssignmentsResult & { readAt?: number }> {
  if (callerWantsFreshReads()) return assembleRosterAssignments(channelName, fetchRosterOccupants);
  let readAt: number | undefined;
  const result = await assembleRosterAssignments(channelName, async ({ scheduleId, isoDate, locationIds }) => {
    const day = await readRosterDay(isoDate);
    readAt = day.readAt;
    return day.occupants.filter((o) => o.scheduleId === scheduleId && locationIds.includes(o.locationId));
  });
  return { ...result, readAt };
}
