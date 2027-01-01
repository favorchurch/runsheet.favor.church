'use server';

import { applyTargetOf, byServiceTime, isApplyPair } from '@/lib/v3/apply/targets';
import type { ApplyTarget, ListApplyTargetsResult } from '@/lib/v3/apply/types';
import { serverLog } from '@/lib/serverLog';
import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { fetchAllRunsheetChannels } from '@/server-actions/v3/internal/runsheetChannelList';

const log = serverLog('v3Apply');

/**
 * The other services of the source's campus and date that this caller may edit, in time order.
 * A Grow runsheet or a template has none.
 */
export async function listApplyTargets(sourceChannelId: number): Promise<ListApplyTargetsResult> {
  const access = await requireV3ChannelEditAccess(sourceChannelId);
  if (!access.allowed) return { success: false, error: access.error };
  const source = { channelId: sourceChannelId, name: access.channelName };
  try {
    const candidates = (await fetchAllRunsheetChannels())
      .map((channel) => ({ channelId: Number(channel.Id), name: channel.Name ?? '' }))
      .filter((channel) => isApplyPair(source, channel));
    let incomplete = false;
    const targets = await Promise.all(
      candidates.map(async ({ channelId }): Promise<ApplyTarget[]> => {
        const allowed = await requireV3ChannelEditAccess(channelId);
        if (!allowed.allowed && allowed.lookupFailed) incomplete = true;
        // Judged again on the live name: the list may still hold one from before a rename.
        const live = { channelId, name: allowed.allowed ? allowed.channelName : '' };
        return allowed.allowed && isApplyPair(source, live) ? [applyTargetOf(live)] : [];
      }),
    );
    return { success: true, targets: targets.flat().sort(byServiceTime), ...(incomplete ? { incomplete: true as const } : {}) };
  } catch (error) {
    log.warn('Could not list the services to apply to:', error instanceof Error ? error.message : error);
    return { success: false, error: 'Could not load the other services. Try again.' };
  }
}
