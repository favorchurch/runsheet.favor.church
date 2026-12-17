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
import { clockTime, icalEndTime, isoDatePart, MAX_RANGE_DAYS } from '@/lib/v3/roster/rosterModel';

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

/**
 * The dates Rock's calendar excludes. Rock writes
 * `EXDATE:20261220/P1D,20261227/P1D`; a plain `20261220`, a date-time and a
 * line with parameters read the same way.
 */
export function excludedDates(ical: string | null | undefined): Set<string> {
  const out = new Set<string>();
  const unfolded = (ical || '').replace(/\r?\n[ \t]/g, '');
  for (const line of unfolded.split(/\r?\n/)) {
    if (!/^EXDATE[:;]/i.test(line)) continue;
    for (const value of line.slice(line.indexOf(':') + 1).split(',')) {
      const m = /^\s*(\d{4})(\d{2})(\d{2})/.exec(value);
      if (m) out.add(`${m[1]}-${m[2]}-${m[3]}`);
    }
  }
  return out;
}

/** The dates in `[from, to]` the schedule runs. Empty for an inactive schedule. */
export function scheduleRunDates(schedule: ScheduleRecord, from: string, to: string): string[] {
  if (!schedule.isActive) return [];
  const end = schedule.effectiveEndDate && schedule.effectiveEndDate < to ? schedule.effectiveEndDate : to;
  if (end < from) return [];
  const excluded = excludedDates(schedule.iCalendarContent);
  return expandIcalOccurrences(schedule.iCalendarContent, from, end, MAX_RANGE_DAYS + 1)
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
