import { extractRunsheetCampus, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { extractChannelTime } from '@/lib/runsheetDate';
import {
  getRunsheetDateKey,
  getRunsheetTimeZone,
  getSegmentProgress,
  readCampusClock,
  type CampusClock,
} from '@/lib/runsheetLiveProgress';
import { parseTimeToMinutes } from '@/lib/runsheetTime';
import type { PlanActivity } from '@/lib/v3/plan/types';
import { formatClock } from '@/v3/workspace/model';
import { serviceHeading } from '@/v3/workspace/heading';

const CAMPUS_NAMES: Record<RunsheetCampusCode, string> = { MNL: 'Manila', BNE: 'Brisbane', SEL: 'Seoul' };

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
  const campus = extractRunsheetCampus(channel.name);
  const rawTime = extractChannelTime(channel.name);
  return {
    id: channel.id,
    name: channel.name,
    title: heading.title,
    time: heading.time,
    startMinutes: rawTime ? parseTimeToMinutes(rawTime) : undefined,
    dateKey,
    timeZone: getRunsheetTimeZone(channel.name),
    campusName: campus ? CAMPUS_NAMES[campus] : CAMPUS_NAMES.MNL,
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

/**
 * The service to open: the one asked for when it is one of today's, otherwise the latest one that
 * has started, otherwise the first of the day. Only today's services can be chosen.
 */
export function chooseService(today: readonly TabService[], requestedId: number | null, now: Date): TabService | null {
  if (today.length === 0) return null;
  const requested = requestedId === null ? undefined : today.find((service) => service.id === requestedId);
  if (requested) return requested;
  const started = today.filter(
    (service) => service.startMinutes !== undefined && readCampusClock(now, service.timeZone).minutes >= service.startMinutes,
  );
  return started[started.length - 1] ?? today[0];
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

/**
 * How many activities from the top have elapsed: their planned end is at or before the campus
 * clock. Planned times only; a service that runs late still reads as elapsed by the plan. Zero when
 * the runsheet is not dated on the clock's day. Planned times never go backwards, so elapsed
 * activities are always a block at the top.
 */
export function elapsedCount(
  activities: ReadonlyArray<Pick<PlanActivity, 'plannedStartMinutes' | 'plannedEndMinutes'>>,
  dateKey: string,
  clock: CampusClock | null,
): number {
  const first = activities.findIndex(
    (a) => getSegmentProgress(dateKey, a.plannedStartMinutes, a.plannedEndMinutes, clock) !== 'past',
  );
  return first < 0 ? activities.length : first;
}

/** "10 activities, 8:00 AM to 9:44 AM". */
export function earlierSummary(elapsed: ReadonlyArray<Pick<PlanActivity, 'plannedStartMinutes' | 'plannedEndMinutes'>>): string {
  const count = elapsed.length;
  const start = elapsed[0]?.plannedStartMinutes ?? 0;
  const end = elapsed[count - 1]?.plannedEndMinutes ?? 0;
  return `${count} ${count === 1 ? 'activity' : 'activities'}, ${formatClock(start)} to ${formatClock(end)}`;
}

/** The thin line between past and upcoming activities. */
export function campusTimeLine(minutes: number, campusName: string): string {
  return `${formatClock(Math.floor(minutes))} ${campusName} time. Activities above were planned for earlier.`;
}
