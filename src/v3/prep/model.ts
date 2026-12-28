/**
 * What the prep line and its sheet say and work out (issue 543, part D). Pure. The runsheet's own clock
 * (Manila's for Global) is what is stored and sent: `shift` only moves what is shown and typed.
 */
import { formatMinutesToTimeWithSeconds } from '@/lib/runsheetTime';
import { isPrepAllowed, prepDayOffset } from '@/lib/v3/prep/model';
import { walkRows } from '@/lib/v3/plan/sections';
import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';
import type { ServiceSchedule } from '@/v3/live-edit/lifecycle';
import { formatServiceDate, titleStartMinutes } from '@/v3/workspace/heading';
import { formatClock, retime } from '@/v3/workspace/model';

const DAY = 24 * 60;
const wrap = (minutes: number) => ((Math.round(minutes) % DAY) + DAY) % DAY;

export interface PrepTimes {
  /** The event's start on the runsheet's own clock. Null for a template or a name without a time. */
  event: number | null;
  /** The event's date, on the runsheet's own clock. */
  dateKey: string | null;
  /** Minutes to add to read a time on the clock shown. 0 but for a Global runsheet read on another campus's clock. */
  shift: number;
}

/** The event a runsheet's prep is measured against. */
export function prepEvent(name: string, schedule: Pick<ServiceSchedule, 'dateKey' | 'template'>): Pick<PrepTimes, 'event' | 'dateKey'> {
  return { event: schedule.template ? null : titleStartMinutes(name), dateKey: schedule.dateKey };
}

/** A start counted from the midnight that begins the event's date: negative on the evening before. */
const placed = (start: number, event: number | null) => start + prepDayOffset(start, event);

/** Later than the event, or more than 12 hours before it: the sheet does not store such a start. */
export const isRefused = (start: number, event: number | null) => event !== null && !isPrepAllowed(start, event);

/** How far everything moves from one start to another. Midnight between the two does not matter. */
export const moveBetween = (from: number, to: number, event: number | null) => placed(to, event) - placed(from, event);

export const shownClock = (minutes: number, { shift }: Pick<PrepTimes, 'shift'>) => formatClock(minutes + shift);

/** "1 hr 30 min". */
export function spanWords(minutes: number): string {
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return [hours ? `${hours} hr` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ') || '0 min';
}

/** "1 hr before 9:00 AM". Empty with no event. */
export function leadWords(start: number, times: PrepTimes): string {
  const { event } = times;
  if (event === null) return '';
  const lead = event - placed(start, event);
  if (lead < 0) return `after the service start, ${shownClock(event, times)}`;
  return lead === 0 ? 'together with the service' : `${spanWords(lead)} before ${shownClock(event, times)}`;
}

/** "Thu 31 Dec" when prep starts on another date than the event, both on the clock shown. Else null. */
export function prepDay(start: number, { event, dateKey, shift }: PrepTimes): string | null {
  if (event === null || !dateKey) return null;
  const dayOf = (minutes: number) => Math.floor((minutes + shift) / DAY);
  const day = dayOf(placed(start, event));
  return day === dayOf(event) ? null : formatServiceDate(dateKey, day);
}

/** The activity running when the event starts, with prep at `start`. Null when none is. */
export function atEvent(rows: readonly PlanActivity[], start: number, event: number): string | null {
  const walk = walkRows(rows, placed(start, event));
  const at = walk.rows.findIndex((row, index) => !rows[index].section && row.plannedStartMinutes <= event && row.liveEndMinutes > event);
  return at < 0 ? null : rows[at].titleText || 'Untitled activity';
}

export const plannedEnd = (rows: readonly PlanActivity[], start: number) => walkRows(rows, start).plannedEndMinutes;

/** "07:30", as a time field holds it. */
export function toInput(minutes: number): string {
  const total = wrap(minutes);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** What was typed on the clock shown, on the runsheet's own clock. Null when it is no time. */
export function fromInput(value: string, shift: number): number | null {
  const parts = /^([01]\d|2[0-3]):([0-5]\d)/.exec(value);
  return parts ? wrap(Number(parts[1]) * 60 + Number(parts[2]) - shift) : null;
}

/** The plan as it reads with another start: every time moves, and lengths, order and set times stay. */
export function withStart<P extends ServicePlan>(plan: P, start: number): P {
  if (plan.serviceStartMinutes === start) return plan;
  return {
    ...plan,
    serviceStart: formatMinutesToTimeWithSeconds(start),
    serviceStartMinutes: start,
    plannedEndMinutes: plannedEnd(plan.activities, start),
    activities: retime(plan.activities, start),
  };
}
