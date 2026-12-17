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

/**
 * A recurrence the shared expander cannot walk (monthly or yearly). Its dates
 * cannot be listed, so the schedule is reported instead of showing only its first date.
 */
export function hasUnsupportedRecurrence(ical: string | null | undefined): boolean {
  const freq = ruleParts(ical || '').FREQ;
  return freq !== undefined && freq !== 'WEEKLY' && freq !== 'DAILY';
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
  return expandIcalOccurrences(alignedToWindow(schedule.iCalendarContent, from), from, end, MAX_RANGE_DAYS + 1)
    .map((occurrence) => occurrence.date)
    .filter((date) => !excluded.has(date) && (!schedule.effectiveStartDate || date >= schedule.effectiveStartDate));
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
