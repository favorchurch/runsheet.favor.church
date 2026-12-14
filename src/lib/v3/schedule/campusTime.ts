/**
 * Campus time zones. Rock stores schedule times as floating campus wall-clock
 * values, so "today" and every date shown for a campus is read in its zone,
 * never the server's or the device's.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';

export const CAMPUS_TIME_ZONES: Record<RunsheetCampusCode, string> = {
  MNL: 'Asia/Manila',
  BNE: 'Australia/Brisbane',
  SEL: 'Asia/Seoul',
};

/** YYYY-MM-DD for `now` in the campus time zone. */
export function campusToday(campus: RunsheetCampusCode, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CAMPUS_TIME_ZONES[campus],
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
