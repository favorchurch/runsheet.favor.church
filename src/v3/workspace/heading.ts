import { parseTimeToMinutes } from '@/lib/runsheetTime';
import { formatClock } from './model';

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
    const time = formatClock(parseTimeToMinutes(segments[segments.length - 1]));
    const middle = segments.slice(1, -1);
    return {
      title: segments[0],
      time,
      sub: [...middle, description].filter(Boolean).join(' · '),
    };
  }
  return { title: name.trim() || 'Runsheet', sub: description };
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
