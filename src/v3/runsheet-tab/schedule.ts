import { extractRunsheetCampus, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { extractChannelTime } from '@/lib/runsheetDate';
import { getRunsheetDateKey, getRunsheetTimeZone, readCampusClock } from '@/lib/runsheetLiveProgress';
import { parseTimeToMinutes } from '@/lib/runsheetTime';
import { campusName, servicePhase, type ServiceWindow } from '@/v3/live-edit/lifecycle';
import { formatServiceDate, serviceHeading } from '@/v3/workspace/heading';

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

/**
 * The service the Runsheet tab opens (SPEC 13.1, R10): the one asked for when it is one of today's,
 * otherwise the one running now (first activity start to planned end, campus time; when two overlap,
 * the one whose planned window starts last, keeping the earlier row on a tie), otherwise the next
 * one today (earliest planned window start), otherwise the last one (latest planned window start).
 * Only today's services can be chosen.
 */
export function chooseService<T extends TodayService>(today: readonly T[], requestedId: number | null, now: Date): T | null {
  if (today.length === 0) return null;
  const requested = requestedId === null ? undefined : today.find((service) => service.id === requestedId);
  if (requested) return requested;
  const phase = (service: T) => servicePhase(service.dateKey, service.window, readCampusClock(now, service.timeZone));
  const best = (pool: readonly T[], later: boolean) =>
    pool.reduce<T | undefined>(
      (kept, service) => (!kept || (later ? service.window.start > kept.window.start : service.window.start < kept.window.start) ? service : kept),
      undefined,
    );
  const running = today.filter((service) => phase(service) === 'running');
  if (running.length > 0) return best(running, true) ?? null;
  const upcoming = today.filter((service) => phase(service) === 'upcoming');
  if (upcoming.length > 0) return best(upcoming, false) ?? null;
  return best(today, true) ?? today[today.length - 1];
}

/** "Sun 20 Dec" from YYYY-MM-DD. */
export function formatServiceDate(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getUTCDay()];
  const monthName = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][date.getUTCMonth()];
  return `${weekday} ${date.getUTCDate()} ${monthName}`;
}

/** "Sunday Service, Sun 20 Dec, 9:00 AM". */
export function describeService(service: Pick<TabService, 'title' | 'dateKey' | 'time'>): string {
  return [service.title, formatServiceDate(service.dateKey), service.time].filter(Boolean).join(', ');
}
