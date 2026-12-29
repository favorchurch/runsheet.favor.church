import { extractRunsheetCampus, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { extractChannelTime } from '@/lib/runsheetDate';
import { getRunsheetDateKey, getRunsheetTimeZone, minutesSince, readCampusClock } from '@/lib/runsheetLiveProgress';
import { parseTimeToMinutes } from '@/lib/runsheetTime';
import { campusName, servicePhase, type ServiceWindow } from '@/v3/live-edit/lifecycle';
import { formatServiceDate, serviceHeading, titleStartMinutes } from '@/v3/workspace/heading';

export { formatServiceDate };

/** What the Runsheet tab needs to know about one dated runsheet, read from its channel name. */
export interface TabService {
  id: number;
  name: string;
  /** "Sunday Service". */
  title: string;
  /** "9:00 AM", when the name carries a start time. */
  time?: string;
  /** Minutes past midnight, campus-local. */
  startMinutes?: number;
  /** YYYY-MM-DD in the runsheet's own campus. */
  dateKey: string;
  timeZone: string;
  /** "Manila": the campus whose clock the tab shows. */
  campusName: string;
}

export interface TabChannel {
  id: number;
  name: string;
}

/** Undated runsheets (and templates) are not services on a day, so the tab never offers them. */
export function toTabService(channel: TabChannel): TabService | null {
  const dateKey = getRunsheetDateKey(channel.name);
  if (!dateKey) return null;
  const heading = serviceHeading(channel.name);
  const rawTime = extractChannelTime(channel.name);
  return {
    id: channel.id,
    name: channel.name,
    title: heading.title,
    time: heading.time,
    startMinutes: rawTime ? parseTimeToMinutes(rawTime) : undefined,
    dateKey,
    timeZone: getRunsheetTimeZone(channel.name),
    campusName: campusName(channel.name),
  };
}

function ofCampus(channels: readonly TabChannel[], campus: RunsheetCampusCode | null): TabService[] {
  const services: TabService[] = [];
  for (const channel of channels) {
    // A person with a known home campus sees that campus's services; others see what access allows.
    if (campus && extractRunsheetCampus(channel.name) !== campus) continue;
    const service = toTabService(channel);
    if (service) services.push(service);
  }
  return services;
}

function byStart(a: TabService, b: TabService): number {
  return (
    a.dateKey.localeCompare(b.dateKey) ||
    (a.startMinutes ?? Infinity) - (b.startMinutes ?? Infinity) ||
    a.title.localeCompare(b.title) ||
    a.id - b.id
  );
}

/** Services dated today on their own campus's calendar, earliest first. */
export function servicesToday(channels: readonly TabChannel[], now: Date, campus: RunsheetCampusCode | null): TabService[] {
  return ofCampus(channels, campus)
    .filter((service) => service.dateKey === readCampusClock(now, service.timeZone).dateKey)
    .sort(byStart);
}

const NOON = 12 * 60;

/**
 * Services of the day before or after that may be running now, told from the name alone, so that only
 * these are read besides today's: yesterday's until noon (it may run past midnight), and tomorrow's
 * event before noon once it is 12 hours away (its prep may be this evening).
 */
export function servicesNear(channels: readonly TabChannel[], now: Date, campus: RunsheetCampusCode | null): TabService[] {
  return ofCampus(channels, campus)
    .filter((service) => {
      const clock = readCampusClock(now, service.timeZone);
      const fromToday = minutesSince(clock.dateKey, { dateKey: service.dateKey, minutes: 0 });
      if (fromToday === -24 * 60) return clock.minutes < NOON;
      const event = titleStartMinutes(service.name);
      return fromToday === 24 * 60 && event !== null && event < NOON && clock.minutes >= event + NOON;
    })
    .sort(byStart);
}

/** The next service after today, for the empty state. */
export function nextService(channels: readonly TabChannel[], now: Date, campus: RunsheetCampusCode | null): TabService | null {
  const upcoming = ofCampus(channels, campus)
    .filter((service) => service.dateKey > readCampusClock(now, service.timeZone).dateKey)
    .sort(byStart);
  return upcoming[0] ?? null;
}

/** A positive Rock id: no leading zero, at most nine digits. Anything else is not a choice. */
export function parseServiceParam(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : null;
}

/** One of today's services with its planned span, read from its plan. */
export interface TodayService extends TabService {
  window: ServiceWindow;
}

/** Whether a read service belongs to now: dated today on its campus, or running across a midnight. */
export function isCurrent(service: TodayService, now: Date): boolean {
  const clock = readCampusClock(now, service.timeZone);
  return service.dateKey === clock.dateKey || servicePhase(service.dateKey, service.window, clock) === 'running';
}

/** When a window starts, on one scale for services of different dates. */
export const startsAt = (service: TodayService): number =>
  minutesSince('1970-01-01', { dateKey: service.dateKey, minutes: service.window.start });

/** The moment a window starts, in minutes, comparable between services on different clocks. */
export function startMoment(service: TodayService): number {
  const wall = startsAt(service);
  const shown = minutesSince('1970-01-01', readCampusClock(new Date(wall * 60_000), service.timeZone));
  return wall - Math.round(shown - wall);
}

/**
 * The service the Runsheet tab opens (SPEC 13.1, R10): the one asked for when it is one of today's,
 * otherwise the one running now (first activity start to planned end, campus time), otherwise the
 * next one today, otherwise the last one. Order comes from each plan's window, never the row order
 * or the time in a channel name: when two run at once the one whose window starts last wins, and a
 * tie keeps the earlier row. Only the services passed in can be chosen: today's and those running.
 */
export function chooseService<T extends TodayService>(today: readonly T[], requestedId: number | null, now: Date): T | null {
  if (today.length === 0) return null;
  const requested = requestedId === null ? undefined : today.find((service) => service.id === requestedId);
  if (requested) return requested;
  const phase = (service: T) => servicePhase(service.dateKey, service.window, readCampusClock(now, service.timeZone));
  const pick = (phaseName: 'running' | 'upcoming' | 'past', latest: boolean) =>
    today
      .filter((service) => phase(service) === phaseName)
      .reduce<T | undefined>(
        (kept, service) =>
          !kept || (latest ? startsAt(service) > startsAt(kept) : startsAt(service) < startsAt(kept)) ? service : kept,
        undefined,
      );
  return pick('running', true) ?? pick('upcoming', false) ?? pick('past', true) ?? today[today.length - 1];
}

/** "Sunday Service, Sun 20 Dec, 9:00 AM". */
export function describeService(service: Pick<TabService, 'title' | 'dateKey' | 'time'>): string {
  return [service.title, formatServiceDate(service.dateKey), service.time].filter(Boolean).join(', ');
}
