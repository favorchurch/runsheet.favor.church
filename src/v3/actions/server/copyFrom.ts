import 'server-only';

import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { requireV3ChannelEditAccess, requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { fetchAllRunsheetChannels } from '@/server-actions/v3/internal/runsheetChannelList';
import { loadSharedPlanDetails } from '@/server-actions/v3/internal/sharedPlanSource';
import { ChannelIdSchema } from '@/server-actions/v3/plan/schemas';
import { hasGrowRole } from '@/lib/permissions';
import { canViewRunsheetChannel } from '@/lib/runsheetChannelAccess';
import { extractChannelTime, sortRunsheetChannels } from '@/lib/runsheetDate';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import type { LoadCopySourceResult } from '../copyFrom';
import { plainText } from '../fieldModel';
import { copySources } from '../services';
import type { ListServicesResult } from '../types';

/*
 * The source side of "Copy rows from another service": which runsheets may be copied from, and reading
 * one. Not a 'use server' module, so the browser cannot call it: copyRows.ts exports the actions.
 */

/** View access on the source, edit access on this runsheet, and both of one campus. Null when refused. */
export async function copyFromAccess(input: { sourceId: number; targetId: number }) {
  const [source, target] = await Promise.all([
    requireV3ChannelViewAccess(input.sourceId),
    requireV3ChannelEditAccess(input.targetId),
  ]);
  if (!source.allowed || !target.allowed) return null;
  if (copySources({ channelId: input.targetId, name: target.channelName }, [{ channelId: input.sourceId, name: source.channelName, time: '' }]).length !== 1) return null;
  return { ctx: { channelId: input.targetId, actor: target.actor }, sourceName: source.channelName, targetName: target.channelName };
}

/** Every service of this runsheet's campus, past or coming, that the caller may view. */
export async function findCopySources(targetId: number): Promise<ListServicesResult> {
  if (!ChannelIdSchema.safeParse(targetId).success) return { success: false, error: 'Invalid channel id.' };
  try {
    const target = await requireV3ChannelEditAccess(targetId);
    if (!target.allowed) return { success: false, error: target.error };
    const [channels, growSchedules] = await Promise.all([
      fetchAllRunsheetChannels(),
      hasGrowRole(target.session) ? fetchGrowSchedules() : Promise.resolve([]),
    ]);
    const viewable = channels
      .filter((channel) => channel.Name && canViewRunsheetChannel(target.session, channel.Name, growSchedules))
      .map((channel) => ({ channelId: Number(channel.Id), name: channel.Name, time: extractChannelTime(channel.Name) }));
    return { success: true, services: sortRunsheetChannels(copySources({ channelId: targetId, name: target.channelName }, viewable)) };
  } catch {
    return { success: false, error: 'Could not load services from Rock. Try again.' };
  }
}

/** The source's activities for choosing rows: no people, notes, key roles or times. */
export async function readCopySource(input: { sourceId: number; targetId: number }): Promise<LoadCopySourceResult> {
  const unreadable = { success: false as const, error: 'Could not read this service. Nothing was copied.' };
  if (!ChannelIdSchema.safeParse(input?.sourceId).success || !ChannelIdSchema.safeParse(input.targetId).success) return unreadable;
  try {
    const access = await copyFromAccess(input);
    if (!access) return { success: false, error: 'You cannot copy from this service.' };
    const { details } = await loadSharedPlanDetails(input.sourceId, true);
    // The name decided the access, so a rename in between is read again.
    if (details.name !== access.sourceName) return unreadable;
    const plan = buildServicePlan({ details, canEdit: false, roster: null });
    return {
      success: true,
      rows: plan.activities.map((activity, index) => ({
        id: activity.id,
        number: index + 1,
        title: activity.titleText || plainText(activity.title),
        section: Boolean(activity.section),
        durationMinutes: activity.durationMinutes,
        songItemId: activity.songItemId,
      })),
    };
  } catch {
    return unreadable;
  }
}
