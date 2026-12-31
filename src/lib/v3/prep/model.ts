/**
 * A runsheet's prep start against its event (issue 543, part D). The stored clock names no day. At or
 * before the event's clock it is on the event's own date, whatever the gap: the classic editor allows a
 * whole day of set up. Later than the event's clock it is the evening before, up to 12 hours back, and
 * further back than that it counts as after the event, on its date.
 *
 * A plan's rows are timed as clock times of the event's date, walking past midnight. Where prep falls
 * on another day, the window and the clock are moved by that whole day here and nowhere else.
 */
import { minutesSince, type CampusClock } from '@/lib/runsheetLiveProgress';

const DAY_MINUTES = 24 * 60;
const MAX_LEAD_MINUTES = 12 * 60;

const wrap = (minutes: number) => ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;

/** Whether a new prep start may be stored: together with the event or up to 12 hours before it. */
export function isPrepAllowed(startMinutes: number, eventMinutes: number): boolean {
  return wrap(eventMinutes - startMinutes) <= MAX_LEAD_MINUTES;
}

/** Why a start may not be stored, with the event's clock as it is shown. Null when it may. */
export function prepRefusal(startMinutes: number, eventMinutes: number, eventClock: string): string | null {
  if (isPrepAllowed(startMinutes, eventMinutes)) return null;
  return wrap(startMinutes) < wrap(eventMinutes)
    ? `Prep can start at most ${MAX_LEAD_MINUTES / 60} hours before the service, ${eventClock}.`
    : `Prep starts before the service, ${eventClock}, or together with it.`;
}

/**
 * -1440, 0 or 1440: what to add to `startMinutes` so it counts from the midnight that begins the event's
 * date. Zero with no event time. A start already counted that way gets zero.
 */
export function prepDayOffset(startMinutes: number, eventMinutes: number | null | undefined): number {
  if (eventMinutes === null || eventMinutes === undefined) return 0;
  const clock = wrap(startMinutes);
  const real = clock > eventMinutes && isPrepAllowed(clock, eventMinutes) ? clock - DAY_MINUTES : clock;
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
