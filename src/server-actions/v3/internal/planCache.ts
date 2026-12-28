import 'server-only';

import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';
import { callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';
import { serverLog } from '@/lib/serverLog';
import type { V3ChannelAccessResult } from './channelAccess';
import { loadSharedPlanDetails, type SharedPlanEntry } from './sharedPlanSource';

const log = serverLog('v3PlanCache');

/**
 * How long a shared plan entry is served before it is refreshed in the background (the stale copy is
 * served meanwhile). Plan writes through V3 purge the entry at once, so this window only covers
 * changes made elsewhere in Rock.
 */
export const PLAN_CACHE_REVALIDATE_SECONDS = 30;

export function planCacheTag(channelId: number): string {
  return `v3-plan:${channelId}`;
}

/** Proof that the caller passed `requireV3ChannelViewAccess` for the channel being read. */
export type AllowedChannelAccess = Extract<V3ChannelAccessResult, { allowed: true }>;

/**
 * The part of a plan every permitted viewer sees, from the Next.js data cache. The entry is keyed
 * only by channel id, so it must never hold anything that depends on who is asking; it is also
 * read only after the caller's access to this channel was decided, which the `access` argument
 * requires. Preacher notes and every other per-person field are added by the caller, per request.
 * Writes and conflict checks never read this: they go straight to Rock.
 */
export function readSharedPlanDetails(channelId: number, _access: AllowedChannelAccess): Promise<SharedPlanEntry> {
  if (callerWantsFreshReads()) return loadSharedPlanDetails(channelId);
  return unstable_cache(loadSharedPlanDetails, ['v3-plan-shared'], {
    tags: [planCacheTag(channelId)],
    revalidate: PLAN_CACHE_REVALIDATE_SECONDS,
  })(channelId);
}

/**
 * Drops a channel's shared plan entry and the client router cache, so the next read after a plan
 * write loads from Rock. rockBulkSaveRunsheetItems is the only caller: every V3 plan write goes
 * through it and it purges once per save that sent a Rock write, even a partly failed one. A failure
 * to invalidate is logged and not thrown: the write already happened, and the entry still expires
 * on its own.
 */
export function invalidatePlanCache(channelId: number): void {
  for (const invalidate of [
    () => revalidateTag(planCacheTag(channelId)),
    () => revalidatePath(`/services/${channelId}`),
    () => revalidatePath('/runsheet'),
  ]) {
    try {
      invalidate();
    } catch (error) {
      log.warn(`Could not invalidate the plan cache for channel ${channelId}:`, error instanceof Error ? error.message : error);
    }
  }
}
