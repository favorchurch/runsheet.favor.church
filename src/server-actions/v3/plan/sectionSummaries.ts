import 'server-only';

import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { sectionSummary } from '@/lib/v3/sections/change/words';
import { assertAskedChannel } from '@/lib/rockChannelAnswer';
import { htmlToPlainText } from '@/lib/richText';
import { parseStartTimeFromRunsheetName, parseTimeToMinutes } from '@/lib/runsheetTime';
import type { V3ChangeEntryInput } from '@/lib/v3/store/types';
import { rockGet } from '@/server-actions/internal/rockFetch';

export interface ChannelInfo {
  typeId: number;
  startMinutes: number;
}

/** The channel as Rock has it now: its item type, and the start its set times count from. */
export async function readChannelInfo(channelId: number): Promise<ChannelInfo | null> {
  const channel = (await rockGet(`/ContentChannels/${channelId}`, undefined, true)) as
    | { ContentChannelTypeId?: number; Name?: string; ForeignKey?: string | null }
    | null;
  if (!channel?.ContentChannelTypeId) return null;
  assertAskedChannel(channel, channelId);
  const start = channel.ForeignKey?.trim() || parseStartTimeFromRunsheetName(channel.Name ?? '');
  return { typeId: channel.ContentChannelTypeId, startMinutes: parseTimeToMinutes(start) };
}

/**
 * Words each SECTION entry that has no summary of its own, so no version and no changes feed shows the
 * stored form. A start that cannot be read leaves the end worded relative to it.
 */
export async function withSectionSummaries(channelId: number, entries: V3ChangeEntryInput[]): Promise<V3ChangeEntryInput[]> {
  const unworded = (entry: V3ChangeEntryInput) => entry.fieldKey === SECTION_FIELD_KEY && !entry.summary;
  if (!entries.some(unworded)) return entries;
  const channel = await readChannelInfo(channelId).catch(() => null);
  return entries.map((entry) =>
    unworded(entry)
      ? { ...entry, summary: sectionSummary(htmlToPlainText(entry.itemLabel ?? ''), entry.beforeValue, entry.afterValue, channel?.startMinutes) }
      : entry,
  );
}
