import { extractRunsheetCampus } from '@/lib/runsheetCampus';
import { extractChannelDate, extractChannelTime, extractChannelTitleDisplay } from '@/lib/runsheetDate';
import { resolveSiblings } from '@/lib/runsheetSiblings';
import type { ServiceOption } from './types';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "11AM" or "9:30 pm" as "11:00 AM" or "9:30 PM". Anything else comes back as it was. */
export function formatServiceTime(time: string): string {
  const match = time.trim().match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(AM|PM)$/i);
  if (!match) return time.trim();
  return `${Number(match[1])}:${match[2] ?? '00'} ${match[3].toUpperCase()}`;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** The campus is part of every runsheet name and the same for everything listed together, so labels leave it out. */
function withoutCampus(title: string): string {
  return title.replace(/\b(MNL|MANILA|BNE|BRISBANE|SEL|SEOUL)\b/gi, ' ').replace(/\s+/g, ' ').trim();
}

/** "Sunday Service · 11:00 AM · today", or "... · Sun 6 Dec" for another day. */
export function serviceLabel(service: Pick<ServiceOption, 'name' | 'time'>, now: Date): string {
  const title = withoutCampus(extractChannelTitleDisplay(service.name)) || extractChannelTitleDisplay(service.name);
  const time = formatServiceTime(service.time || extractChannelTime(service.name));
  const date = extractChannelDate(service.name);
  const day = !date ? '' : sameDay(date, now) ? 'today' : `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return [title, time, day].filter(Boolean).join(' · ');
}

/** Same campus and date: the services copy-changes targets, via the shared sibling rules. */
export function copyTargets(source: Pick<ServiceOption, 'channelId' | 'name'>, services: readonly ServiceOption[]): ServiceOption[] {
  const siblingIds = new Set(
    resolveSiblings(source.channelId, source.name, services.map((s) => ({ id: s.channelId, name: s.name, time: s.time }))).map((s) => s.channelId),
  );
  return services.filter((service) => siblingIds.has(service.channelId));
}

/** Services this one can be compared with: siblings first, then others of the same campus, newest date first. */
export function compareTargets(source: Pick<ServiceOption, 'channelId' | 'name'>, services: readonly ServiceOption[]): ServiceOption[] {
  const campus = extractRunsheetCampus(source.name);
  const siblings = copyTargets(source, services);
  const siblingIds = new Set(siblings.map((s) => s.channelId));
  const others = services
    .filter((s) => s.channelId !== source.channelId && !siblingIds.has(s.channelId))
    .filter((s) => !campus || extractRunsheetCampus(s.name) === campus)
    .sort((a, b) => (extractChannelDate(b.name)?.getTime() ?? 0) - (extractChannelDate(a.name)?.getTime() ?? 0));
  return [...siblings, ...others];
}
