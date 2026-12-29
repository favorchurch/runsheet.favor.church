'use server';

import { assertCallerMayWrite, CallerRefused } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { isRedisEnabled } from '@/server-actions/internal/redisClient';
import { rockDelete, rockGet } from '@/server-actions/internal/rockFetch';
import { WriteLockBusyError, withWriteLock } from '@/server-actions/internal/writeLock';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { invalidateServiceCaches } from '@/v3/actions/server/invalidateService';

/** Rock throttles bursts, so item deletes go out a few at a time rather than all at once. */
const ITEM_DELETE_BATCH_SIZE = 5;

/**
 * Runs `work` under the runsheet lock Save holds: the "section-change" field lock of item 0. With Redis set up the
 * key is claimed as a write lease, which tells a held lock from Redis being down. Without Redis, Save's lock lives in
 * this instance's memory, so it is taken from the field lock itself.
 */
async function withRunsheetLock<T>(channelId: number, work: () => Promise<T>): Promise<T> {
  if (isRedisEnabled()) return withWriteLock(`runsheet:v3:field:${channelId}:0:section-change`, work);
  const release = await acquireFieldLock(channelId, 0, 'section-change');
  if (!release) throw new WriteLockBusyError();
  try {
    return await work();
  } finally {
    await release();
  }
}

export async function rockDeleteServiceRunsheet(channelId: number): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    if (!Number.isSafeInteger(channelId) || channelId <= 0) {
      return { success: false, error: 'Invalid runsheet.' };
    }
    // Before the lock and the "already gone" answer.
    assertCallerMayWrite({ method: 'DELETE', path: `/ContentChannels/${channelId}` });

    const session = await getRockSession();
    const access = await assertRunsheetEditAccess(session, channelId);
    if (!access.allowed) {
      // Already gone (double click, second tab, another editor): the goal state is met.
      if (access.notFound) return { success: true };
      return { success: false, error: access.error };
    }

    await withRunsheetLock(channelId, async () => {
      // 1. Fetch items attached to the ContentChannel. Uncached: a stale list
      // would miss recently added rows and leave the channel undeletable.
      const items = (await rockGet(
        '/ContentChannelItems',
        { $filter: `ContentChannelId eq ${channelId}`, $select: 'Id' },
        true,
        { mustBeList: true },
      )) as Array<{ Id: number }> | null;

      // 2. Delete item rows first to prevent FK constraint issues
      if (!items || items.some((item) => !item || typeof item.Id !== 'number' || !Number.isSafeInteger(item.Id) || item.Id <= 0)) {
        throw new Error('Invalid Rock response: /ContentChannelItems');
      }
      const itemIds = items.map((item) => item.Id);
      for (let i = 0; i < itemIds.length; i += ITEM_DELETE_BATCH_SIZE) {
        await Promise.all(
          itemIds
            .slice(i, i + ITEM_DELETE_BATCH_SIZE)
            .map((itemId) => rockDelete(`/ContentChannelItems/${itemId}`, undefined, [404])),
        );
      }

      // 3. Delete the ContentChannel (404 = already gone, so a retry after a
      // partial failure finishes the job instead of erroring).
      await rockDelete(`/ContentChannels/${channelId}`, undefined, [404]);
    });

    // The channel is gone: drop its shared plan and the cached screens that listed it.
    invalidateServiceCaches(channelId);
    return { success: true };
  } catch (err: any) {
    // A refusal, or a lock that was never held: no row was touched.
    if (err instanceof CallerRefused || err instanceof WriteLockBusyError) return { success: false, error: err.message };
    console.error('Error deleting runsheet content channel:', err);
    return { success: false, error: 'Failed to delete runsheet. Some rows may have been removed; please try deleting again.' };
  }
}
