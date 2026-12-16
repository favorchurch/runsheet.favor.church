import 'server-only';

import { revalidatePath } from 'next/cache';
import { serverLog } from '@/lib/serverLog';
import { invalidatePlanCache } from '@/server-actions/v3/internal/planCache';

const log = serverLog('v3ServiceCache');

/**
 * Called after a service was created or deleted in Rock. It drops the channel's shared plan entry
 * (its cache tag) and the pages that show that plan, and the client router cache of every screen
 * that lists services (Home, Services, the Runsheet tab), so the next tap reads the change instead
 * of a copy. Neither step throws: the write already happened, and a copy that cannot be dropped
 * still expires on its own.
 */
export function invalidateServiceCaches(channelId: number): void {
  invalidatePlanCache(channelId);
  try {
    revalidatePath('/', 'layout');
  } catch (error) {
    log.warn(`Could not invalidate the router cache after a write to channel ${channelId}:`, error instanceof Error ? error.message : error);
  }
}
