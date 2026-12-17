/**
 * When a Rock Schedule actually runs, for the leader roster: only active
 * schedules, minus the dates Rock's calendar excludes (iCalendar EXDATE), inside
 * the schedule's effective window. A schedule can be active while one date on
 * its calendar is excluded, so activity and the date are separate checks.
 *
 * Dates are plain `YYYY-MM-DD` strings and times `HH:MM`, as Rock keeps them for
 * the campus, so no server time zone moves a service.
 */
import { expandIcalOccurrences, scheduleStartTime } from '@/lib/scheduleOccurrences';
import { addIsoDays, clockTime, icalEndTime, isoDatePart, MAX_RANGE_DAYS } from '@/lib/v3/roster/rosterModel';

export interface ScheduleRecord {
  id: number;
  name: string;
  /** Rock's schedule switch. Only an explicit false is inactive. */
  isActive: boolean;
  iCalendarContent: string;
  weeklyTimeOfDay: string | null;
  effectiveStartDate: string | null;
  effectiveEndDate: string | null;
}

/** Reads a Rock Schedule row. Returns null when the row has no usable id. */
export function scheduleFromRow(row: any): ScheduleRecord | null {
  const id = Number(row?.Id);
  if (!Number.isInteger(id) || id <= 0) return null;
  return {
    id,
    name: String(row.Name || '').trim(),
    isActive: row.IsActive !== false && String(row.IsActive).toLowerCase() !== 'false',
    iCalendarContent: typeof row.iCalendarContent === 'string' ? row.iCalendarContent : '',
    weeklyTimeOfDay: typeof row.WeeklyTimeOfDay === 'string' ? row.WeeklyTimeOfDay : null,
    effectiveStartDate: isoDatePart(row.EffectiveStartDate),
    effectiveEndDate: isoDatePart(row.EffectiveEndDate),
  };
}

/** Days an EXDATE value covers: `P7D`, `P2W` or `PT48H` after the slash. A bare date, or a period this cannot read, is one day. */
function periodDays(period: string | undefined): number {
  const m = /^P(?:(\d+)D|(\d+)W|T(\d+)H)$/i.exec((period || '').trim());
  if (!m) return 1;
  const days = m[1] ? Number(m[1]) : m[2] ? Number(m[2]) * 7 : Math.ceil(Number(m[3]) / 24);
  return Math.min(Math.max(days, 1), MAX_RANGE_DAYS);
}

/**
 * The dates Rock's calendar excludes. Rock writes
 * `EXDATE:20261220/P1D,20261227/P7D`: a start date and how long the exclusion
 * lasts. A plain `20261220`, a date-time and a line with parameters read the
 * same way, as one day.
 */
export function excludedDates(ical: string | null | undefined): Set<string> {
  const out = new Set<string>();
  const unfolded = (ical || '').replace(/\r?\n[ \t]/g, '');
  for (const line of unfolded.split(/\r?\n/)) {
    if (!/^EXDATE[:;]/i.test(line)) continue;
    for (const value of line.slice(line.indexOf(':') + 1).split(',')) {
      const [start, period] = value.trim().split('/');
      const m = /^(\d{4})(\d{2})(\d{2})/.exec(start);
      if (!m) continue;
      const first = `${m[1]}-${m[2]}-${m[3]}`;
      for (let day = 0; day < periodDays(period); day++) out.add(day === 0 ? first : addIsoDays(first, day));
    }
  }
  return out;
}

const RRULE_LINE = /^RRULE:(.*)$/im;
const DTSTART_DATE = /^(DTSTART[^:\r\n]*:)(\d{8})/im;

function ruleParts(ical: string): Record<string, string> {
  const rule = RRULE_LINE.exec(ical)?.[1] ?? '';
  return Object.fromEntries(
    rule
      .trim()
      .split(';')
      .filter(Boolean)
      .map((part) => {
        const [key, value] = part.split('=');
        return [key.toUpperCase(), (value || '').toUpperCase()];
      }),
  );
}

const SUPPORTED_FREQUENCIES = new Set(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']);

/**
 * A repeat rule no expander here can walk (hourly, by the minute or second).
 * A schedule with one has no listable dates, so it is reported instead of
 * showing only its first date.
 */
export function hasUnsupportedRecurrence(ical: string | null | undefined): boolean {
  const freq = ruleParts(ical || '').FREQ;
  return freq !== undefined && !SUPPORTED_FREQUENCIES.has(freq);
}

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MAX_MONTH_STEPS = 6000;

const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const weekdayOf = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();
const numberList = (value: string | undefined) =>
  (value || '').split(',').map((v) => parseInt(v, 10)).filter((n) => Number.isInteger(n) && n !== 0);

/** The day numbers of one month a monthly rule's BYDAY, BYMONTHDAY and BYSETPOS select. */
function monthDays(y: number, m: number, rule: Record<string, string>, startDay: number): number[] {
  const dim = daysInMonth(y, m);
  const byMonthDay = numberList(rule.BYMONTHDAY).map((n) => (n > 0 ? n : dim + 1 + n)).filter((d) => d >= 1 && d <= dim);
  let byDay: number[] | null = null;
  if (rule.BYDAY) {
    const picked = new Set<number>();
    for (const token of rule.BYDAY.split(',')) {
      const t = /^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(token.trim());
      if (!t) continue;
      const weekday = WEEKDAYS.indexOf(t[2]);
      const matching = Array.from({ length: dim }, (_, i) => i + 1).filter((d) => weekdayOf(y, m, d) === weekday);
      if (!t[1]) matching.forEach((d) => picked.add(d));
      else {
        const n = parseInt(t[1], 10);
        const day = n > 0 ? matching[n - 1] : matching[matching.length + n];
        if (day !== undefined) picked.add(day);
      }
    }
    byDay = [...picked];
  }
  let days: number[];
  if (rule.BYMONTHDAY && byDay) days = byMonthDay.filter((d) => byDay.includes(d));
  else if (rule.BYMONTHDAY) days = byMonthDay;
  else if (byDay) days = byDay;
  else days = startDay <= dim ? [startDay] : [];
  days = [...new Set(days)].sort((a, b) => a - b);
  const setPos = numberList(rule.BYSETPOS);
  if (setPos.length > 0) days = setPos.map((n) => (n > 0 ? days[n - 1] : days[days.length + n])).filter((d) => d !== undefined);
  return days.sort((a, b) => a - b);
}

/** The start date of each RDATE value, as `YYYY-MM-DD`. */
function rdates(ical: string): string[] {
  const out: string[] = [];
  for (const line of ical.split(/\r?\n/)) {
    if (!/^RDATE[:;]/i.test(line)) continue;
    for (const value of line.slice(line.indexOf(':') + 1).split(',')) {
      const m = /^\s*(\d{4})(\d{2})(\d{2})/.exec(value);
      if (m) out.push(`${m[1]}-${m[2]}-${m[3]}`);
    }
  }
  return out;
}

/**
 * The dates of a monthly or yearly rule in `[from, to]`: BYDAY with or without
 * an ordinal (`2SU`, `-1FR`), BYMONTHDAY (negative counts from the month's
 * end), BYSETPOS, BYMONTH (yearly), INTERVAL, COUNT and UNTIL. Without a day
 * rule it repeats DTSTART's day. DTSTART itself and RDATE dates are always
 * occurrences. Months are walked from DTSTART so INTERVAL and COUNT keep their
 * phase and total.
 */
function expandMonthlyYearly(ical: string, from: string, to: string): string[] {
  const start = DTSTART_DATE.exec(ical)?.[2];
  const rule = ruleParts(ical);
  if (!start) return [];
  const sy = Number(start.slice(0, 4));
  const sm = Number(start.slice(4, 6));
  const sd = Number(start.slice(6, 8));
  const startIso = isoOf(sy, sm, sd);
  const yearly = rule.FREQ === 'YEARLY';
  const interval = Math.max(1, parseInt(rule.INTERVAL || '1', 10) || 1);
  const count = rule.COUNT ? parseInt(rule.COUNT, 10) : Infinity;
  const untilRaw = /^(\d{4})(\d{2})(\d{2})/.exec(rule.UNTIL || '');
  const until = untilRaw ? `${untilRaw[1]}-${untilRaw[2]}-${untilRaw[3]}` : null;
  const last = until && until < to ? until : to;
  const yearMonths = numberList(rule.BYMONTH).filter((n) => n >= 1 && n <= 12).sort((a, b) => a - b);

  const found = new Set<string>([startIso]);
  let produced = 1;
  const stepMonths = yearly ? 12 * interval : interval;
  for (let step = 0, index = sy * 12 + (sm - 1); step < MAX_MONTH_STEPS && produced < count; step++, index += stepMonths) {
    const y = Math.floor(index / 12);
    const months = yearly ? (yearMonths.length > 0 ? yearMonths : [sm]) : [(index % 12) + 1];
    if (isoOf(y, months[0], 1) > last) break;
    for (const m of months) {
      for (const d of monthDays(y, m, rule, sd)) {
        const iso = isoOf(y, m, d);
        if (iso < startIso || found.has(iso)) continue;
        if (produced >= count || (until && iso > until)) continue;
        found.add(iso);
        produced++;
      }
    }
  }
  for (const date of rdates(ical)) found.add(date);
  return [...found].filter((d) => d >= from && d <= to).sort();
}

/** The expander walks the calendar day by day from DTSTART and stops after about ten years. */
const ALIGN_AFTER_DAYS = 3000;

/**
 * Moves an open-ended weekly or daily rule's DTSTART forward by whole rule
 * periods to just before `from`, so a long-running schedule is still expanded.
 * The weekday and the INTERVAL phase are unchanged. A rule with COUNT counts
 * from the real DTSTART, so it is left alone.
 */
function alignedToWindow(ical: string, from: string): string {
  const start = DTSTART_DATE.exec(ical)?.[2];
  const rule = ruleParts(ical);
  if (!start || (rule.FREQ !== 'WEEKLY' && rule.FREQ !== 'DAILY') || rule.COUNT) return ical;
  const startDate = `${start.slice(0, 4)}-${start.slice(4, 6)}-${start.slice(6, 8)}`;
  const behind = Math.round((Date.parse(`${from}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000);
  if (behind <= ALIGN_AFTER_DAYS) return ical;
  const interval = Math.max(1, parseInt(rule.INTERVAL || '1', 10) || 1);
  const period = rule.FREQ === 'WEEKLY' ? 7 * interval : interval;
  const moved = addIsoDays(startDate, Math.floor((behind - 1) / period) * period).replace(/-/g, '');
  return ical.replace(DTSTART_DATE, (_all, head) => `${head}${moved}`);
}

/** The dates in `[from, to]` the schedule runs. Empty for an inactive schedule. */
export function scheduleRunDates(schedule: ScheduleRecord, from: string, to: string): string[] {
  if (!schedule.isActive || hasUnsupportedRecurrence(schedule.iCalendarContent)) return [];
  const end = schedule.effectiveEndDate && schedule.effectiveEndDate < to ? schedule.effectiveEndDate : to;
  if (end < from) return [];
  const excluded = excludedDates(schedule.iCalendarContent);
  const freq = ruleParts(schedule.iCalendarContent).FREQ;
  const dates =
    freq === 'MONTHLY' || freq === 'YEARLY'
      ? expandMonthlyYearly(schedule.iCalendarContent, from, end)
      : expandIcalOccurrences(alignedToWindow(schedule.iCalendarContent, from), from, end, MAX_RANGE_DAYS + 1).map((o) => o.date);
  return dates.filter((date) => !excluded.has(date) && (!schedule.effectiveStartDate || date >= schedule.effectiveStartDate));
}

export function scheduleRunsOn(schedule: ScheduleRecord, date: string): boolean {
  return scheduleRunDates(schedule, date, date).length > 0;
}

/** The schedule's campus-local clock: start and end as `HH:MM`. */
export function scheduleClock(schedule: ScheduleRecord): { startTime: string | null; endTime: string | null } {
  return {
    startTime: clockTime(scheduleStartTime(schedule.iCalendarContent, schedule.weeklyTimeOfDay)),
    endTime: icalEndTime(schedule.iCalendarContent),
  };
}
