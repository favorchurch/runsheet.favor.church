import { parseTimeToMinutes } from '@/lib/runsheetTime';
import type { ServiceSchedule } from '@/v3/live-edit/lifecycle';
import { formatServiceClock } from './model';
import { formatFavorMinutes, type GlobalViewerTime } from './globalTime';

export interface ServiceHeading {
  title: string;
  time?: string;
  sub: string;
}

const TIME_SEGMENT = /^(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(AM|PM)$/i;

/**
 * Splits a runsheet name in the `{prefix} // {date} // {time}` shape (generateRunsheetTitle) into the
 * service header's title, start time and sub line. Other names are shown as they are.
 */
export function serviceHeading(name: string, subtitle = ''): ServiceHeading {
  const segments = name.split('//').map((part) => part.trim()).filter(Boolean);
  const description = subtitle.trim();
  if (segments.length >= 2 && TIME_SEGMENT.test(segments[segments.length - 1])) {
    const time = formatServiceClock(parseTimeToMinutes(segments[segments.length - 1]));
    const middle = segments.slice(1, -1);
    return {
      title: segments[0],
      time,
      sub: [...middle, description].filter(Boolean).join(' · '),
    };
  }
  return { title: name.trim() || 'Runsheet', sub: description };
}

/** The start time a `{prefix} // {date} // {time}` name carries, in minutes past midnight, or null. */
export function titleStartMinutes(name: string): number | null {
  const last = name.split('//').map((part) => part.trim()).filter(Boolean).at(-1);
  return last && TIME_SEGMENT.test(last) ? parseTimeToMinutes(last) : null;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sun 20 Dec" from YYYY-MM-DD, `dayShift` days later. */
export function formatServiceDate(dateKey: string, dayShift = 0): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + dayShift));
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

export interface WorkspaceHeading extends ServiceHeading {
  /** "Sun 13 Dec", for a dated service. */
  date?: string;
}

/**
 * T21: the workspace header of a dated service reads time, date, campus and venue (SPEC 13.2), the
 * same from Services and the Runsheet tab. Other runsheets keep the heading split from their name.
 * A Global runsheet reads "<name> · 6PM" over "Wed 20 Jan · Global", in Favor time and in the viewer's
 * zone (`viewer`; Manila's own when it is not given). A template reads its own name (`templateName`),
 * as in the Templates list, not its channel's.
 */
export function workspaceHeading(
  name: string,
  subtitle: string,
  schedule: ServiceSchedule,
  viewer?: GlobalViewerTime,
  templateName?: string,
): WorkspaceHeading {
  const heading = serviceHeading(name, subtitle);
  if (!schedule.dateKey) return schedule.template ? { ...heading, title: templateName || heading.title, sub: '' } : heading;
  if (schedule.global) {
    const start = titleStartMinutes(name);
    return {
      title: heading.title,
      time: start === null ? undefined : formatFavorMinutes(start + (viewer?.shiftMinutes ?? 0)),
      date: formatServiceDate(schedule.dateKey, viewer?.dayShift),
      sub: [schedule.campusName, subtitle.trim()].filter(Boolean).join(' · '),
    };
  }
  return {
    title: heading.title,
    time: heading.time,
    date: formatServiceDate(schedule.dateKey),
    sub: [schedule.campusName, subtitle.trim()].filter(Boolean).join(' · '),
  };
}

export type PlanLoadState = 'no-access' | 'error';

/**
 * How a failed plan load reads to the person: No access when the server refused or hid the
 * runsheet (outside their campus, Kids or Grow team, or gone), otherwise a retryable error.
 */
export function planLoadState(result: { error: string; notFound?: boolean }): PlanLoadState {
  if (result.notFound) return 'no-access';
  if (/^Unauthorized\b|do not have access|Invalid channel id|Runsheet not found/i.test(result.error)) return 'no-access';
  return 'error';
}
