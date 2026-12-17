import 'server-only';

import { unstable_cache } from 'next/cache';
import { extractRunsheetCampus, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { parseStartTimeFromRunsheetName, parseTimeToMinutes } from '@/lib/runsheetTime';
import { isRosterRow } from '@/lib/v3/plan/planModel';
import { normalizeDuration } from '@/lib/v3/plan/timeline';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import type { ServiceWindow } from '@/v3/live-edit/lifecycle';
import { rockGetPublic } from '@/server-actions/internal/rockFetch';
import { type AllowedChannelAccess, PLAN_CACHE_REVALIDATE_SECONDS, planCacheTag } from './planCache';

type TimingChannel = { Name: string; ForeignKey?: string; ContentChannelTypeId: number };
type TimingAttribute = { Value?: string; PersistedTextValue?: string; ValueFormatted?: string };
type TimingItem = { Id: number; Title?: string; AttributeValues?: Record<string, TimingAttribute | undefined> };

/** V3 timelines start at the plan's start and sum normalized durations of activity rows only. */
export function serviceWindowFromTimingRows(
  channel: Pick<TimingChannel, 'Name' | 'ForeignKey'>,
  items: readonly TimingItem[],
): ServiceWindow {
  const start = parseTimeToMinutes(channel.ForeignKey?.trim() || parseStartTimeFromRunsheetName(channel.Name));
  const end = items.reduce((clock, item) => {
    const titleAttr = item.AttributeValues?.[TITLE_FIELD_KEY];
    const title = (typeof titleAttr?.Value === 'string' ? titleAttr.Value : titleAttr?.PersistedTextValue || titleAttr?.ValueFormatted) || item.Title;
    if (typeof item.Id !== 'number' || isRosterRow({ title })) return clock;
    return clock + normalizeDuration(parseFloat(item.AttributeValues?.[DURATION_FIELD_KEY]?.Value || ''));
  }, start);
  return { start, end };
}

/** Project only the clock window; do not load a plan, roster, people, or the notes attribute. */
async function loadWindow(channelId: number, campus: RunsheetCampusCode, authorizedName: string): Promise<ServiceWindow | null> {
  const channel = await rockGetPublic(
    '/ContentChannels/' + channelId,
    { $select: 'Name,ForeignKey,ContentChannelTypeId' },
    true,
  ) as TimingChannel | null;
  if (
    channel?.ContentChannelTypeId !== 13 ||
    channel.Name?.trim() !== authorizedName ||
    extractRunsheetCampus(channel.Name) !== campus
  ) return null;
  // Rock returns item attributes as a group. Use only TITLE (to exclude Roster rows) and DURATION;
  // never resolve names or retain the item payload in the shared cache.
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
  return unstable_cache(loadWindow, ['v3-live-window'], {
    tags: [planCacheTag(channelId)],
    revalidate: PLAN_CACHE_REVALIDATE_SECONDS,
  })(channelId, campus, access.channelName);
}
