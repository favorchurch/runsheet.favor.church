/**
 * Issue 625: which events of the Rock schedules are listed before they have a runsheet. This is the one
 * place that decides the kinds. Global events are always listed.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';

/** Kinds of campus services that are listed. */
export const AWAITING_TYPES: readonly ServiceType[] = ['sunday', 'youth', 'events', 'grow'];

/** How many days ahead a repeating service is listed. An event with dates of its own has no limit. */
export const REPEATING_DAYS_AHEAD = 56;

/** Schedule folders in Rock that hold no services, with all that is under them: Internal / Staff, Team Nights, CIW, Conferences. */
export const LEFT_OUT_FOLDERS = [484, 485, 486, 533];

/** The day of the weekly youth service of a campus. Youth that repeats on another day is not listed. */
const YOUTH_DAY: Partial<Record<RunsheetCampusCode, string>> = { MNL: 'SA', BNE: 'FR' };

/** Names that are no service of their own: Connect events, set-up times, other gatherings and tests. */
const LEFT_OUT_NAMES = /\b(?:connect|ingress|egress|huddle|outreach|sunday youth|test|sample)\b/i;

/** Whether an event comes back every week or day by a rule. */
export const repeats = (ical: string) => /^RRULE[:;].*FREQ=(?:WEEKLY|DAILY)/im.test(ical);
const isDaily = (ical: string) => /^RRULE[:;].*FREQ=DAILY/im.test(ical);

/** The days a weekly schedule names (`SA`, `TU,TH`), else the day it starts on. */
function weekdays(ical: string): string | undefined {
  const named = /^RRULE[:;].*BYDAY=([A-Z,]+)/im.exec(ical)?.[1];
  const start = /^DTSTART[^:\r\n]*:(\d{4})(\d{2})(\d{2})/im.exec(ical);
  if (named || !start) return named;
  return ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][new Date(Date.UTC(+start[1], +start[2] - 1, +start[3])).getUTCDay()];
}

/** How far ahead the dates of this schedule are listed, in days, or null when none are. */
export function awaitingDaysAhead(
  schedule: { name: string; iCalendarContent: string },
  type: ServiceType,
  campus: RunsheetCampusCode,
): number | null {
  const { name, iCalendarContent: ical } = schedule;
  if (!AWAITING_TYPES.includes(type) || LEFT_OUT_NAMES.test(name)) return null;
  if (isDaily(ical)) return null;
  if (!repeats(ical)) return Infinity;
  if (type === 'youth' && weekdays(ical) !== YOUTH_DAY[campus]) return null;
  // An event that repeats every week is a gathering, not a service that is planned.
  return type === 'events' ? null : REPEATING_DAYS_AHEAD;
}
