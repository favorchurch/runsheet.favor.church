import 'server-only';

import { unstable_cache } from 'next/cache';
import { callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';
import { isGlobalRunsheetTitle } from '@/lib/runsheetCampus';
import type { ServiceWindow } from '@/v3/live-edit/lifecycle';
import { loadChannelWindow } from './liveWindowSource';
import { type AllowedChannelAccess, PLAN_CACHE_REVALIDATE_SECONDS, planCacheTag } from './planCache';

/**
 * The clock window of a Global runsheet, in Manila time, for Home's live link. A Global runsheet
 * names no campus, so `readLiveWindow` refuses it; this reader takes a Global title and no other.
 * `access` is proof that the person may view this channel under this name.
 */
export function readGlobalLiveWindow(channelId: number, access: AllowedChannelAccess): Promise<ServiceWindow | null> {
  if (!isGlobalRunsheetTitle(access.channelName)) return Promise.resolve(null);
  if (callerWantsFreshReads()) return loadChannelWindow(channelId, access.channelName);
  return unstable_cache(loadChannelWindow, ['v3-global-live-window'], {
    tags: [planCacheTag(channelId)],
    revalidate: PLAN_CACHE_REVALIDATE_SECONDS,
  })(channelId, access.channelName);
}
