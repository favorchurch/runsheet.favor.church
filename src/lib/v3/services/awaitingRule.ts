/**
 * Issue 625: which events of the Rock schedules are listed before they have a runsheet. This is the one
 * place that decides the kinds. Global events are always listed.
 */
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';

/** Kinds of campus services that are listed. */
export const AWAITING_TYPES: readonly ServiceType[] = ['sunday', 'youth', 'events', 'grow'];

/** How many days ahead a repeating service is listed. An event with dates of its own has no limit. */
export const REPEATING_DAYS_AHEAD = 56;

/** Schedule folders in Rock that hold no services: Internal / Staff, Team Nights, CIW, Conferences. */
const LEFT_OUT_FOLDERS: ReadonlySet<number> = new Set([484, 485, 486, 533]);

/** Names that are no service of their own: Connect events, set-up times, other gatherings and tests. */
const LEFT_OUT_NAMES = /\b(?:connect|ingress|egress|huddle|outreach|sunday youth|test|sample)\b/i;

const repeats = (ical: string) => /^RRULE[:;].*FREQ=(?:WEEKLY|DAILY)/im.test(ical);
const isDaily = (ical: string) => /^RRULE[:;].*FREQ=DAILY/im.test(ical);

/** How far ahead the dates of this schedule are listed, in days, or null when none are. */
export function awaitingDaysAhead(
  schedule: { name: string; categoryId: number; iCalendarContent: string },
  type: ServiceType,
): number | null {
  const { name, categoryId, iCalendarContent: ical } = schedule;
  if (!AWAITING_TYPES.includes(type) || LEFT_OUT_FOLDERS.has(categoryId) || LEFT_OUT_NAMES.test(name)) return null;
  if (isDaily(ical)) return null;
  if (!repeats(ical)) return Infinity;
  // An event that repeats every week is a gathering, not a service that is planned.
  return type === 'events' ? null : REPEATING_DAYS_AHEAD;
}
