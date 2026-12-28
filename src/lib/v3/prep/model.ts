/**
 * A runsheet's prep start against its event (issue 543, part D). The stored clock names no day: it is
 * the last such time before the event, up to 12 hours, and further before than that counts as after it.
 *
 * A plan's rows are timed as clock times of the event's date, walking past midnight. Where prep falls
 * on another day, the window and the clock are moved by that whole day here and nowhere else.
 */
import { minutesSince, type CampusClock } from '@/lib/runsheetLiveProgress';

const DAY_MINUTES = 24 * 60;
const MAX_LEAD_MINUTES = 12 * 60;

/**
 * -1440, 0 or 1440: what to add to `startMinutes` so it counts from the midnight that begins the event's
 * date. Zero with no event time. A start already counted that way gets zero.
 */
export function prepDayOffset(startMinutes: number, eventMinutes: number | null | undefined): number {
  if (eventMinutes === null || eventMinutes === undefined) return 0;
  const lead = (((eventMinutes - startMinutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const real = eventMinutes - lead + (lead > MAX_LEAD_MINUTES ? DAY_MINUTES : 0);
  return Math.round((real - startMinutes) / DAY_MINUTES) * DAY_MINUTES;
}

/** A planned window counted from the event date's midnight. The same object when nothing moves. */
export function prepWindow<T extends { start: number; end: number }>(window: T, eventMinutes: number | null | undefined): T {
  const offset = prepDayOffset(window.start, eventMinutes);
  return offset === 0 ? window : { ...window, start: window.start + offset, end: window.end + offset };
}

/** `clock` on the scale the rows are timed on, dated as the service, so row times compare directly. */
export function planClock(dateKey: string, startMinutes: number, eventMinutes: number | null | undefined, clock: CampusClock): CampusClock {
  return { dateKey, minutes: minutesSince(dateKey, clock) - prepDayOffset(startMinutes, eventMinutes) };
}
