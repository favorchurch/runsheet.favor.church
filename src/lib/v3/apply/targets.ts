import { extractChannelTime } from '@/lib/runsheetDate';
import { isGrowRunsheetTitle } from '@/lib/runsheetKind';
import { resolveSiblings } from '@/lib/runsheetSiblings';
import { parseTimeToMinutes } from '@/lib/runsheetTime';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { isTemplateChannelName } from '@/lib/v3/templates/model';
import type { ApplyTarget } from './types';

interface NamedChannel {
  channelId: number;
  name: string;
}

/** Grow runsheets and templates neither offer changes nor take them. */
export function isApplyExcluded(name: string): boolean {
  return isGrowRunsheetTitle(name) || isTemplateChannelName(name) || isMasterTemplateName(name);
}

/** Another service of the same campus and date, by the shared sibling rules. */
export function isApplyPair(source: NamedChannel, target: NamedChannel): boolean {
  if (source.channelId === target.channelId || isApplyExcluded(source.name) || isApplyExcluded(target.name)) return false;
  return resolveSiblings(source.channelId, source.name, [{ id: target.channelId, name: target.name, time: '' }]).length === 1;
}

export function applyTargetOf(channel: NamedChannel): ApplyTarget {
  return { channelId: channel.channelId, name: channel.name, time: extractChannelTime(channel.name) };
}

/** Earliest first; a service whose name has no time goes last. */
export function byServiceTime(a: ApplyTarget, b: ApplyTarget): number {
  const minutes = (target: ApplyTarget) => (target.time ? parseTimeToMinutes(target.time) : 24 * 60);
  return minutes(a) - minutes(b) || a.name.localeCompare(b.name) || a.channelId - b.channelId;
}
