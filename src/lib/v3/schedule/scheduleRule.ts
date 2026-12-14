/**
 * The schedule rule a planner fills in under "New schedule", and the
 * iCalendar text Rock stores for it.
 *
 * The iCalendar shape mirrors the RSVP app's `buildScheduleICal`
 * (rsvp.favor.church src/lib/rock/scheduleRules.ts): CRLF lines, floating
 * campus wall-clock DTSTART and DTEND (no Z, no TZID), and for weekly rules
 * `RRULE:FREQ=WEEKLY[;UNTIL=YYYYMMDDT235959];BYDAY=..`. The one difference is
 * UNTIL. RSVP still writes T000000 until runsheet.favor.church#171 covers its
 * half, and both forms name the same last date. Extracting one shared package
 * is a follow-up.
 */
import { formatIcalTime } from '@/lib/scheduleOccurrences';

export const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export type ScheduleRepeat = 'once' | 'weekly';

/** A rule that has passed `validateScheduleRule`. Dates are YYYY-MM-DD, times HH:mm. */
export type ScheduleRule =
  | { kind: 'once'; date: string; startTime: string; endTime: string }
  | { kind: 'weekly'; date: string; startTime: string; endTime: string; days: Weekday[]; lastDate?: string };

/** Raw form values as the "New schedule" form holds them. */
export interface NewScheduleInput {
  name?: string | null;
  repeats?: ScheduleRepeat | null;
  startTime?: string | null;
  endTime?: string | null;
  days?: readonly string[] | null;
  /** Weekly only, optional. */
  lastDate?: string | null;
}

/** Field errors keyed by the form field they sit under. Wording follows SPEC section 6. */
export interface ScheduleFieldErrors {
  name?: string;
  repeats?: string;
  time?: string;
  days?: string;
  lastDate?: string;
  date?: string;
}

export const SCHEDULE_MESSAGES = {
  name: 'Enter a schedule name.',
  repeats: 'Choose One time or Weekly.',
  timeMissing: 'Enter a start and an end time.',
  timeOrder: 'End time must be after start time.',
  days: 'Choose at least one day.',
  lastDate: 'Last date must be on or after the first date.',
  date: 'Choose a valid date.',
} as const;

/** Rock's Schedule.Name is nvarchar(50). */
export const SCHEDULE_NAME_MAX = 50;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

function isTime(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  return Boolean(m) && +m![1] <= 23 && +m![2] <= 59;
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(isoDate: string): Weekday {
  return WEEKDAYS[new Date(`${isoDate}T00:00:00Z`).getUTCDay()];
}

/**
 * Checks the form against SPEC section 6 and returns the rule, or the field
 * errors to show. `date` is the service date chosen above the schedule; for a
 * weekly rule it is the first date the rule may fall on.
 */
export function validateScheduleRule(
  date: string,
  input: NewScheduleInput,
): { ok: true; name: string; rule: ScheduleRule } | { ok: false; errors: ScheduleFieldErrors } {
  const errors: ScheduleFieldErrors = {};
  const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
  if (!name) errors.name = SCHEDULE_MESSAGES.name;
  else if (name.length > SCHEDULE_NAME_MAX) errors.name = `Use at most ${SCHEDULE_NAME_MAX} characters.`;

  if (!isIsoDate(date)) errors.date = SCHEDULE_MESSAGES.date;

  const { startTime, endTime } = input;
  if (!startTime || !endTime) errors.time = SCHEDULE_MESSAGES.timeMissing;
  else if (!isTime(startTime) || !isTime(endTime)) errors.time = SCHEDULE_MESSAGES.timeMissing;
  // HH:mm strings compare in clock order. A service past midnight is refused, as in RSVP.
  else if (endTime <= startTime) errors.time = SCHEDULE_MESSAGES.timeOrder;

  // A missing value is the form's default, One time; anything else unknown is refused, not guessed.
  if (input.repeats != null && input.repeats !== 'once' && input.repeats !== 'weekly') {
    errors.repeats = SCHEDULE_MESSAGES.repeats;
  }
  const weekly = input.repeats === 'weekly';
  const chosen: readonly unknown[] = Array.isArray(input.days) ? input.days : [];
  const days = weekly ? WEEKDAYS.filter((d) => chosen.includes(d)) : [];
  if (weekly && days.length === 0) errors.days = SCHEDULE_MESSAGES.days;

  const lastDate = weekly && input.lastDate ? input.lastDate : undefined;
  if (lastDate !== undefined && (!isIsoDate(lastDate) || (isIsoDate(date) && lastDate < date))) {
    errors.lastDate = SCHEDULE_MESSAGES.lastDate;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const base = { date, startTime: startTime!, endTime: endTime! };
  if (!weekly) return { ok: true, name, rule: { kind: 'once', ...base } };

  const rule: ScheduleRule = { kind: 'weekly', ...base, days, ...(lastDate ? { lastDate } : {}) };
  // The first chosen weekday on or after the date must still fall on or before the last date.
  if (!firstScheduleDate(rule)) return { ok: false, errors: { lastDate: SCHEDULE_MESSAGES.lastDate } };
  return { ok: true, name, rule };
}

/**
 * The rule's first occurrence: the date itself for a one-time rule, else the
 * first chosen weekday on or after the date (null when the last date comes
 * before it). Weekly creates the runsheet for this date only.
 */
export function firstScheduleDate(rule: ScheduleRule): string | null {
  if (rule.kind === 'once') return rule.date;
  for (let i = 0; i < 7; i++) {
    const day = addDays(rule.date, i);
    if (rule.lastDate && day > rule.lastDate) return null;
    if (rule.days.includes(weekdayOf(day))) return day;
  }
  return null;
}

/** Up to `limit` occurrence dates, for the "Next dates" preview. */
export function nextScheduleDates(rule: ScheduleRule, limit = 4): string[] {
  const first = firstScheduleDate(rule);
  if (!first) return [];
  if (rule.kind === 'once') return [first];
  const out: string[] = [];
  for (let day = first; out.length < limit; day = addDays(day, 1)) {
    if (rule.lastDate && day > rule.lastDate) break;
    if (rule.days.includes(weekdayOf(day))) out.push(day);
  }
  return out;
}

const compactDate = (iso: string) => iso.replace(/-/g, '');
const compactTime = (hhmm: string) => `${hhmm.replace(':', '')}00`;

/**
 * RFC 5545 text for Rock's Schedule.iCalendarContent, in RSVP's shape.
 * DTSTART is the first occurrence, so Rock's own EffectiveStartDate and every
 * reader (Runsheet's `expandIcalOccurrences`, RSVP) agree on it.
 */
export function buildScheduleICal(rule: ScheduleRule): string {
  const first = firstScheduleDate(rule);
  if (!first) throw new Error('Schedule rule has no occurrence');
  const lines = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    `DTSTART:${compactDate(first)}T${compactTime(rule.startTime)}`,
    `DTEND:${compactDate(first)}T${compactTime(rule.endTime)}`,
  ];
  if (rule.kind === 'weekly') {
    const parts = ['FREQ=WEEKLY'];
    // UNTIL runs to the end of the last date, so a service later that day is kept.
    // A midnight UNTIL from RSVP or earlier Runsheet versions still lists the last date.
    if (rule.lastDate) parts.push(`UNTIL=${compactDate(rule.lastDate)}T235959`);
    parts.push(`BYDAY=${rule.days.join(',')}`);
    lines.push(`RRULE:${parts.join(';')}`);
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
}

/**
 * The lines that decide when a schedule occurs (DTSTART, DTEND, RRULE), so a
 * stored schedule can be recognised whatever else Rock adds to its text. A
 * midnight UNTIL and the end-of-day UNTIL name the same last date, so they match.
 */
export function icalTimingLines(ical: string): string[] {
  return (ical || '')
    .split(/\r?\n/)
    .map((line) => line.trim().toUpperCase())
    .filter((line) => /^(DTSTART|DTEND|RRULE)[:;]/.test(line))
    .map((line) => line.replace(/UNTIL=(\d{8})T(?:000000|235959)(?=;|$)/, 'UNTIL=$1T235959'))
    .sort();
}

/** The rule's start as a runsheet title time slot: "18:00" -> "6PM", "09:30" -> "9:30AM". */
export function scheduleTimeLabel(rule: Pick<ScheduleRule, 'startTime'>): string {
  return formatIcalTime(compactTime(rule.startTime));
}
