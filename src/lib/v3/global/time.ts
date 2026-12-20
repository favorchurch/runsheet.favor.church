/**
 * Timezone and Favor display formatting helpers for Global shared events.
 *
 * Global event schedules in Rock are anchored to Asia/Manila (UTC+8, no DST).
 * Every viewer sees the event converted via real IANA timezone rules, formatted
 * in Favor style (never ":00", never a space before AM/PM, e.g. "6PM", "6:30PM").
 */
import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { CAMPUS_TIME_ZONES } from '@/lib/v3/schedule/campusTime';

export const GLOBAL_TIME_ZONE = 'Asia/Manila';

export interface ConvertedEventTime {
  /** Local calendar date in the target zone (YYYY-MM-DD). */
  date: string;
  /** Favor-formatted 12-hour time (never ":00", never a space before AM/PM). */
  time: string;
  /** 24-hour HH:MM in the target zone. */
  time24: string;
  /** Whole-day shift relative to the Asia/Manila occurrence date (-1, 0, +1). */
  dayShift: number;
}

export interface CampusEventTime extends ConvertedEventTime {
  campus: RunsheetCampusCode;
  /** e.g. "6PM MNL", "8PM BNE", "7PM SEL". */
  label: string;
}

/** True when `isoDate` is a real calendar date in `YYYY-MM-DD` form. */
export function isValidIsoDate(isoDate: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

/**
 * Formats 24-hour `(hours, minutes)` in Favor style:
 * - Never prints `:00` for on-the-hour times (`18, 0` -> `"6PM"`).
 * - Never prints a space before AM/PM (`18, 30` -> `"6:30PM"`).
 */
export function formatFavorTime(hours24: number, minutes: number): string {
  if (!Number.isInteger(hours24) || hours24 < 0 || hours24 > 23) {
    throw new RangeError(`Invalid hours24: ${hours24}`);
  }
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 59) {
    throw new RangeError(`Invalid minutes: ${minutes}`);
  }
  const suffix = hours24 >= 12 ? 'PM' : 'AM';
  const hour12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return minutes === 0 ? `${hour12}${suffix}` : `${hour12}:${String(minutes).padStart(2, '0')}${suffix}`;
}

/**
 * Formats any recognized time string (`"18:00"`, `"18:00:00"`, `"6:00 PM"`, `"6:30PM"`)
 * into Favor format (`"6PM"`, `"6:30PM"`), or null when unrecognized.
 */
export function formatFavorTimeString(rawTime: string): string | null {
  const trimmed = rawTime.trim();
  if (!trimmed) return null;

  const ampm = /^(\d{1,2})(?::(\d{2})(?::(\d{2}))?)?\s*(AM|PM)$/i.exec(trimmed);
  if (ampm) {
    const h12 = Number(ampm[1]);
    const mm = ampm[2] ? Number(ampm[2]) : 0;
    const ss = ampm[3] ? Number(ampm[3]) : 0;
    if (h12 < 1 || h12 > 12 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return null;
    const isPm = ampm[4].toUpperCase() === 'PM';
    const hh = isPm ? (h12 === 12 ? 12 : h12 + 12) : h12 === 12 ? 0 : h12;
    return formatFavorTime(hh, mm);
  }

  const h24 = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (h24) {
    const hh = Number(h24[1]);
    const mm = Number(h24[2]);
    const ss = h24[3] ? Number(h24[3]) : 0;
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return null;
    return formatFavorTime(hh, mm);
  }

  return null;
}

/**
 * Parses an Asia/Manila occurrence date (`YYYY-MM-DD`) and 24-hour time
 * (`HH:MM` or `HH:MM:SS`) into an exact UTC `Date` instant.
 */
export function manilaInstant(manilaDate: string, manilaTime24: string): Date | null {
  if (!isValidIsoDate(manilaDate)) return null;
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(manilaTime24.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const ss = m[3] ? Number(m[3]) : 0;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return null;
  // Asia/Manila is permanently UTC+8 (no DST).
  const instant = new Date(`${manilaDate}T${m[1]}:${m[2]}:${m[3] || '00'}+08:00`);
  return Number.isNaN(instant.getTime()) ? null : instant;
}

/**
 * Converts an Asia/Manila occurrence date + 24-hour time into any IANA timezone
 * using `Intl.DateTimeFormat`, returning Favor-formatted time and day shift.
 */
export function convertManilaTimeToZone(
  manilaDate: string,
  manilaTime24: string,
  timeZone: string,
): ConvertedEventTime | null {
  const instant = manilaInstant(manilaDate, manilaTime24);
  if (!instant) return null;

  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(instant);
  } catch {
    return null;
  }

  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hourStr = get('hour');
  const minuteStr = get('minute');
  if (!year || !month || !day || !hourStr || !minuteStr) return null;

  const rawHour = Number(hourStr);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(minuteStr);
  const date = `${year}-${month}-${day}`;
  const dayShift = Math.round(
    (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${manilaDate}T00:00:00Z`)) / 86_400_000,
  );

  return {
    date,
    time: formatFavorTime(hour, minute),
    time24: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    dayShift,
  };
}

/**
 * Formats an Asia/Manila occurrence time for a Favor campus (`MNL`, `BNE`, `SEL`)
 * using real IANA timezone conversion.
 *
 * Example: Manila 18:00 -> `6PM MNL`, `8PM BNE`, `7PM SEL`.
 */
export function formatGlobalEventTimeForCampus(
  manilaDate: string,
  manilaTime24: string,
  campus: RunsheetCampusCode,
): CampusEventTime | null {
  const converted = convertManilaTimeToZone(manilaDate, manilaTime24, CAMPUS_TIME_ZONES[campus]);
  if (!converted) return null;
  return {
    ...converted,
    campus,
    label: `${converted.time} ${campus}`,
  };
}

/** Converts an Asia/Manila occurrence time for all three Favor campuses. */
export function formatAllCampusTimes(
  manilaDate: string,
  manilaTime24: string,
): Record<RunsheetCampusCode, CampusEventTime> | null {
  const result = {} as Record<RunsheetCampusCode, CampusEventTime>;
  for (const campus of RUNSHEET_CAMPUS_CODES) {
    const formatted = formatGlobalEventTimeForCampus(manilaDate, manilaTime24, campus);
    if (!formatted) return null;
    result[campus] = formatted;
  }
  return result;
}
