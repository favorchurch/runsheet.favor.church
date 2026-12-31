import { extractChannelDate, extractChannelTime, extractChannelTitleDisplay, parseTimeToSortSignature } from '@/lib/runsheetDate';
import { compactTime } from '@/v3/actions/compareModel';
import { copyTargets, formatServiceTime } from '@/v3/actions/services';
import type { ServiceOption } from '@/v3/actions/types';

/** One service of a day at one venue, as a tab names it (issue 670). */
export interface DayService {
  channelId: number;
  /** "10AM", or the runsheet's own name when it has no time. */
  text: string;
}

const NONE: readonly DayService[] = [];

/** The day the open service belongs to. It outlives a switch, so the next service has its tabs at once. */
let day: readonly DayService[] = NONE;

const venueOf = (name: string) => extractChannelTitleDisplay(name).toLowerCase();

/** Every service of the same campus, venue and day in time order, this one included. Empty when it is the only one. */
export function servicesOfDay(self: { channelId: number; name: string }, services: readonly ServiceOption[]): readonly DayService[] {
  const date = extractChannelDate(self.name)?.getTime();
  if (date === undefined) return NONE;
  const others = copyTargets(self, services).filter(
    (option) => option.channelId !== self.channelId && venueOf(option.name) === venueOf(self.name) && extractChannelDate(option.name)?.getTime() === date,
  );
  if (others.length === 0) return NONE;
  const own = services.find((option) => option.channelId === self.channelId) ?? { ...self, time: '' };
  return [own, ...others]
    .map((option) => {
      const time = option.time || extractChannelTime(option.name);
      return { channelId: option.channelId, text: compactTime(formatServiceTime(time)) || option.name, at: parseTimeToSortSignature(time) || '99' };
    })
    .sort((a, b) => a.at.localeCompare(b.at) || a.channelId - b.channelId)
    .map(({ channelId, text }) => ({ channelId, text }));
}

/** Keeps the day of the service on screen. A service alone on its day ends the day it was in. */
export function rememberDay(channelId: number, services: readonly DayService[]): void {
  if (services.length > 1) day = services;
  else if (day.some((service) => service.channelId === channelId)) day = NONE;
}

/** The remembered day, when this service is in it. */
export function dayOf(channelId: number): readonly DayService[] {
  return day.some((service) => service.channelId === channelId) ? day : NONE;
}

/** Whether both are services of the remembered day. */
export function sameDay(a: number, b: number): boolean {
  return dayOf(a).some((service) => service.channelId === b);
}

/** The service an address opens: /services/12, or the Runsheet tab's ?service=12. */
export function serviceOf(href: string): number | null {
  const url = new URL(href, typeof window === 'undefined' ? 'http://runsheet.local' : window.location.href);
  const named = url.pathname.match(/\/services\/(\d+)\/?$/)?.[1] ?? url.searchParams.get('service') ?? url.searchParams.get('autoService');
  return named && /^\d+$/.test(named) ? Number(named) : null;
}

/** Whether an address opens another service of this one's day: a switch, where nothing unsaved is left behind. */
export function switchesTo(channelId: number, href: string): boolean {
  const to = serviceOf(href);
  return to !== null && to !== channelId && sameDay(channelId, to);
}
