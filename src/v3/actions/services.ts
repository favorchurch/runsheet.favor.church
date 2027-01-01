import { extractRunsheetCampus, isGlobalRunsheetTitle } from '@/lib/runsheetCampus';
import { extractChannelDate, extractChannelTime, extractChannelTitleDisplay, parseTimeToSortSignature } from '@/lib/runsheetDate';
import { resolveSiblings } from '@/lib/runsheetSiblings';
import { isMasterTemplateName } from '@/lib/runsheetTemplate';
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

/**
 * A service's title, start time and day ("today" or "Sun 6 Dec"), each on its own. Pass
 * `keepCampus` where services of different campuses sit together (compare), so rows that
 * differ only by campus can be told apart.
 */
export function serviceParts(
  service: Pick<ServiceOption, 'name' | 'time'>,
  now: Date,
  options: { keepCampus?: boolean } = {},
): { title: string; time: string; day: string } {
  const full = extractChannelTitleDisplay(service.name);
  const title = options.keepCampus ? full : withoutCampus(full) || full;
  const time = formatServiceTime(service.time || extractChannelTime(service.name));
  const date = extractChannelDate(service.name);
  const day = !date ? '' : sameDay(date, now) ? 'today' : `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return { title, time, day };
}

/** "Sunday Service · 11:00 AM · today", or "... · Sun 6 Dec" for another day. */
export function serviceLabel(service: Pick<ServiceOption, 'name' | 'time'>, now: Date): string {
  const { title, time, day } = serviceParts(service, now);
  return [title, time, day].filter(Boolean).join(' · ');
}

/** Same campus and date: the services copy-changes targets, via the shared sibling rules. */
export function copyTargets(source: Pick<ServiceOption, 'channelId' | 'name'>, services: readonly ServiceOption[]): ServiceOption[] {
  const siblingIds = new Set(
    resolveSiblings(source.channelId, source.name, services.map((s) => ({ id: s.channelId, name: s.name, time: s.time }))).map((s) => s.channelId),
  );
  return services.filter((service) => siblingIds.has(service.channelId));
}

/**
 * What Compare offers beside a runsheet, for viewing only (issue 601): a campus service's same-day siblings. A Global
 * event has none, so it gets the campus services of its day by time, then the other Global events, the nearest day
 * first. Where changes may be written is copyTargets, never this.
 */
export function compareOffers(here: Pick<ServiceOption, 'channelId' | 'name'>, services: readonly ServiceOption[]): ServiceOption[] {
  if (!isGlobalRunsheetTitle(here.name)) return copyTargets(here, services);
  const day = extractChannelDate(here.name)?.getTime();
  const others = services
    .filter((service) => service.channelId !== here.channelId && !isMasterTemplateName(service.name))
    .map((service) => {
      const at = extractChannelDate(service.name)?.getTime();
      return { service, away: at === undefined || day === undefined ? Infinity : Math.abs(at - day), time: parseTimeToSortSignature(service.time || extractChannelTime(service.name)) || '99' };
    });
  type Other = (typeof others)[number];
  const byDayThenTime = (a: Other, b: Other) => (a.away === b.away ? a.time.localeCompare(b.time) : a.away - b.away);
  const campus = others.filter(({ service, away }) => away === 0 && extractRunsheetCampus(service.name) !== null);
  const global = others.filter(({ service }) => isGlobalRunsheetTitle(service.name));
  return [...campus.sort(byDayThenTime), ...global.sort(byDayThenTime)].map(({ service }) => service);
}

/** Copy from: every other service of the same campus, on any date. A master template is not a service. */
export function copySources(here: Pick<ServiceOption, 'channelId' | 'name'>, services: readonly ServiceOption[]): ServiceOption[] {
  const campus = extractRunsheetCampus(here.name);
  if (!campus) return [];
  return services.filter((service) =>
    service.channelId !== here.channelId && extractRunsheetCampus(service.name) === campus && !isMasterTemplateName(service.name));
}
