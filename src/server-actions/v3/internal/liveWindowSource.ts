import 'server-only';

import { unstable_cache } from 'next/cache';
import { callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';
import { extractRunsheetCampus, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { assertAskedChannel } from '@/lib/rockChannelAnswer';
import { parseStartTimeFromRunsheetName, parseTimeToMinutes } from '@/lib/runsheetTime';
import { isRosterRow } from '@/lib/v3/plan/planModel';
import { prepWindow } from '@/lib/v3/prep/model';
import { SECTION_FIELD_KEY, parseSection, walkRows } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import type { ServiceWindow } from '@/v3/live-edit/lifecycle';
import { titleStartMinutes } from '@/v3/workspace/heading';
import { rockGetPublic } from '@/server-actions/internal/rockFetch';
import { type AllowedChannelAccess, PLAN_CACHE_REVALIDATE_SECONDS, planCacheTag } from './planCache';

type TimingChannel = { Name: string; ForeignKey?: string; ContentChannelTypeId: number };
type TimingAttribute = { Value?: string; PersistedTextValue?: string; ValueFormatted?: string };
type TimingItem = { Id: number; Title?: string; AttributeValues?: Record<string, TimingAttribute | undefined> };

/** V3 timelines start at the plan's start and end at the walk's planned end, roster rows left out. */
export function serviceWindowFromTimingRows(
  channel: Pick<TimingChannel, 'Name' | 'ForeignKey'>,
  items: readonly TimingItem[],
): ServiceWindow {
  const start = parseTimeToMinutes(channel.ForeignKey?.trim() || parseStartTimeFromRunsheetName(channel.Name));
  const rows = items.flatMap((item) => {
    const titleAttr = item.AttributeValues?.[TITLE_FIELD_KEY];
    const title = (typeof titleAttr?.Value === 'string' ? titleAttr.Value : titleAttr?.PersistedTextValue || titleAttr?.ValueFormatted) || item.Title;
    if (typeof item.Id !== 'number' || isRosterRow({ title })) return [];
    return [{
      durationMinutes: parseFloat(item.AttributeValues?.[DURATION_FIELD_KEY]?.Value || ''),
      section: parseSection(item.AttributeValues?.[SECTION_FIELD_KEY]?.Value),
    }];
  });
  return prepWindow({ start, end: walkRows(rows, start).plannedEndMinutes }, titleStartMinutes(channel.Name));
}

/**
 * Project only the clock window; do not load a plan, roster, people, or the notes attribute. Uncached,
 * and with no campus check: the caller has already allowed this person this channel under this name.
 */
export async function loadChannelWindow(channelId: number, authorizedName: string): Promise<ServiceWindow | null> {
  const channel = await rockGetPublic(
    '/ContentChannels/' + channelId,
    { $select: 'Id,Name,ForeignKey,ContentChannelTypeId' },
    true,
  ) as TimingChannel | null;
  assertAskedChannel(channel, channelId);
  if (channel?.ContentChannelTypeId !== 13 || channel.Name?.trim() !== authorizedName) return null;
  // Rock returns item attributes as a group. Use only TITLE (to exclude Roster rows), DURATION and
  // SECTION; never resolve names or retain the item payload in the shared cache.
  const rows = await rockGetPublic('/ContentChannelItems', {
    $filter: 'ContentChannelId eq ' + channelId,
    $orderby: 'Order asc',
    loadAttributes: 'simple',
  }, true) as TimingItem[] | null;
  return rows ? serviceWindowFromTimingRows(channel, rows) : null;
}

export function readLiveWindow(
  channelId: number,
  campus: RunsheetCampusCode,
  access: AllowedChannelAccess,
): Promise<ServiceWindow | null> {
  if (extractRunsheetCampus(access.channelName) !== campus) return Promise.resolve(null);
  if (callerWantsFreshReads()) return loadChannelWindow(channelId, access.channelName);
  return unstable_cache(loadChannelWindow, ['v3-live-window'], {
    tags: [planCacheTag(channelId)],
    revalidate: PLAN_CACHE_REVALIDATE_SECONDS,
  })(channelId, access.channelName);
}
