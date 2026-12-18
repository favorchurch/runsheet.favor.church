/**
 * Expands the iCalendar content Rock stores on a Schedule into concrete
 * occurrence dates. Covers what Rock's schedule editor actually writes:
 * DTSTART, RDATE lists, WEEKLY/DAILY RRULEs with BYDAY, INTERVAL,
 * UNTIL and COUNT, and EXDATE exclusions (plain and period form). Dates
 * are handled as plain YYYY-MM-DD strings in UTC arithmetic, so the server
 * timezone never shifts a day.
 */

export interface ScheduleOccurrence {
  date: string;
  time: string;
}

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MAX_RRULE_ITERATIONS = 3660;

/** `"190000"` → `"7PM"`, `"083000"` → `"8:30AM"`. */
export function formatIcalTime(hhmm: string): string {
  const hours = parseInt(hhmm.slice(0, 2), 10) || 0;
  const minutes = parseInt(hhmm.slice(2, 4), 10) || 0;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return minutes ? `${hour12}:${String(minutes).padStart(2, '0')}${suffix}` : `${hour12}${suffix}`;
}

function toIsoDate(compact: string): string {
  return `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function dayOfWeek(isoDate: string): number {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}

function readLines(ical: string, name: string): string[] {
  return ical
    .replace(/\r?\n[ \t]/g, '')
    .split(/\r?\n/)
    .filter((line) => line.toUpperCase().startsWith(`${name}:`) || line.toUpperCase().startsWith(`${name};`))
    .map((line) => line.slice(line.indexOf(':') + 1).trim());
}

function parseStamp(value: string): { date: string; time: string } | null {
  const m = value.match(/^(\d{8})(?:T(\d{6}))?/);
  if (!m) return null;
  return { date: toIsoDate(m[1]), time: formatIcalTime(m[2] || '000000') };
}

/** A schedule's start time as `HH:MM:SS` (from DTSTART), or null when it has none. */
export function icalStartTime(ical: string): string | null {
  const m = (readLines(ical || '', 'DTSTART')[0] || '').match(/^\d{8}T(\d{2})(\d{2})(\d{2})/);
  return m ? `${m[1]}:${m[2]}:${m[3]}` : null;
}

/**
 * Resolves a schedule's start time as `HH:MM:SS`.
 * Precedence: DTSTART from iCalendarContent, else WeeklyTimeOfDay, or null
 * when neither yields a valid time.
 */
export function scheduleStartTime(
  ical?: string | null,
  weeklyTimeOfDay?: string | null,
): string | null {
  const fromIcal = ical ? icalStartTime(ical) : null;
  if (fromIcal) return fromIcal;
  if (!weeklyTimeOfDay) return null;
  const m = String(weeklyTimeOfDay).trim().match(/^(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const sec = m[3] ? parseInt(m[3], 10) : 0;
  if (h < 0 || h > 23 || min < 0 || min > 59 || sec < 0 || sec > 59) return null;
  return `${m[1]}:${m[2]}:${m[3] || '00'}`;
}

function expandRrule(rule: string, start: { date: string; time: string }, lastDate: string): ScheduleOccurrence[] {
  const parts = Object.fromEntries(
    rule.split(';').map((p) => {
      const [k, v] = p.split('=');
      return [k.toUpperCase(), (v || '').toUpperCase()];
    }),
  );
  const freq = parts.FREQ;
  if (freq !== 'WEEKLY' && freq !== 'DAILY') return [];

  const interval = Math.max(1, parseInt(parts.INTERVAL || '1', 10) || 1);
  const count = parts.COUNT ? parseInt(parts.COUNT, 10) : Infinity;
  const until = parts.UNTIL ? toIsoDate(parts.UNTIL) : null;
  const end = until && until < lastDate ? until : lastDate;
  const byDay = (parts.BYDAY ? parts.BYDAY.split(',') : [DAY_CODES[dayOfWeek(start.date)]])
    .map((code: string) => DAY_CODES.indexOf(code.slice(-2)))
    .filter((idx: number) => idx >= 0);

  const out: ScheduleOccurrence[] = [];
  // Weeks are counted from the week containing DTSTART (Sunday-based).
  const weekStart = addDays(start.date, -dayOfWeek(start.date));
  for (let i = 0; i < MAX_RRULE_ITERATIONS && out.length < count; i++) {
    const date = addDays(start.date, i);
    if (date > end) break;
    if (freq === 'DAILY') {
      if (i % interval === 0) out.push({ date, time: start.time });
      continue;
    }
    const weekIndex = Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${weekStart}T00:00:00Z`)) / (7 * 86400000));
    if (weekIndex % interval === 0 && byDay.includes(dayOfWeek(date))) {
      out.push({ date, time: start.time });
    }
  }
  return out;
}

/** True for a real calendar date (`20270120`) and, when given, a real time (`T190000`). */
function isValidStamp(date: string, time?: string): boolean {
  const y = Number(date.slice(0, 4));
  const mo = Number(date.slice(4, 6));
  const d = Number(date.slice(6, 8));
  const at = new Date(Date.UTC(y, mo - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d) return false;
  if (!time) return true;
  const [h, mi, s] = [time.slice(1, 3), time.slice(3, 5), time.slice(5, 7)].map(Number);
  return h <= 23 && mi <= 59 && s <= 59;
}

/**
 * Whole days an EXDATE period's duration covers: `P1D` → 1, `P7D`/`P1W` → 7,
 * `PT24H` → 1, `P1DT12H` → 2. Null for anything that is not a valid
 * iCalendar duration (including an empty `T` section), so a malformed value
 * excludes nothing.
 */
function exdatePeriodDays(period: string): number | null {
  const m = /^P(?:(\d+)W|(\d+)D(?:T(?=\d)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?|T(?=\d)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)$/i.exec(
    period.trim(),
  );
  if (!m) return null;
  const n = (v: string | undefined) => Number(v || 0);
  const seconds =
    (n(m[1]) * 7 + n(m[2])) * 86400 + (n(m[3]) + n(m[6])) * 3600 + (n(m[4]) + n(m[7])) * 60 + n(m[5]) + n(m[8]);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.ceil(seconds / 86400);
}

/** The date `days` after `isoDate`, or the far future when that is past what Date can hold. */
function addDaysOrFarFuture(isoDate: string, days: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`) + days * 86400000;
  return Number.isFinite(ms) && ms <= Date.UTC(9999, 11, 31) ? new Date(ms).toISOString().slice(0, 10) : '9999-12-31';
}

interface Exclusions {
  /** Whole-day ranges, `from` inclusive and `until` exclusive (ISO dates). */
  ranges: Array<{ from: string; until: string }>;
  /** Single starts, as `YYYY-MM-DD:<time label>`. */
  times: Set<string>;
}

/**
 * EXDATE values, as whole-day ranges and single excluded starts.
 * Rock's schedule builder writes a period: `EXDATE:20270120/P1D,20270201/P7D`,
 * a start date and how many days it excludes. A period excludes whole days,
 * even when its start carries a time, and its full length is applied. A plain
 * date (`20270120`) excludes that day. A bare date-time (`20270120T190000`)
 * excludes only that start. Invalid dates, times and durations are ignored.
 * Exclusions apply after RRULE expansion, so an excluded date still counts
 * toward COUNT (RFC 5545). The roster's `excludedDates`
 * (src/lib/v3/roster/leader/scheduleDates.ts) reads periods the same way but
 * treats a bare date-time as the whole day.
 */
function readExclusions(ical: string): Exclusions {
  const ranges: Exclusions['ranges'] = [];
  const times = new Set<string>();
  for (const line of readLines(ical, 'EXDATE')) {
    for (const raw of line.split(',')) {
      const m = raw.trim().match(/^(\d{8})(T\d{6})?(Z)?(?:\/(\S+))?$/i);
      if (!m || (m[3] && !m[2]) || !isValidStamp(m[1], m[2])) continue;
      const stamp = parseStamp(m[1] + (m[2] || ''));
      if (!stamp) continue;
      if (m[4] !== undefined) {
        const days = exdatePeriodDays(m[4]);
        if (days !== null) ranges.push({ from: stamp.date, until: addDaysOrFarFuture(stamp.date, days) });
      } else if (!m[2]) ranges.push({ from: stamp.date, until: addDays(stamp.date, 1) });
      else times.add(`${stamp.date}:${stamp.time}`);
    }
  }
  return { ranges, times };
}

function isExcluded(occ: ScheduleOccurrence, exclusions: Exclusions): boolean {
  return (
    exclusions.times.has(`${occ.date}:${occ.time}`) ||
    exclusions.ranges.some((r) => occ.date >= r.from && occ.date < r.until)
  );
}

export function expandIcalOccurrences(
  ical: string,
  fromDate: string,
  effectiveEndDate?: string | null,
  limit = 200,
): ScheduleOccurrence[] {
  const start = parseStamp(readLines(ical || '', 'DTSTART')[0] || '');
  if (!start) return [];

  const endFromEffective = effectiveEndDate ? effectiveEndDate.slice(0, 10) : null;
  // Open-ended rules still need a stopping point.
  const lastDate = endFromEffective || addDays(fromDate, 366);

  const all: ScheduleOccurrence[] = [start];
  for (const line of readLines(ical, 'RDATE')) {
    for (const value of line.split(',')) {
      const stamp = parseStamp(value.trim());
      if (stamp) all.push(stamp);
    }
  }
  const rrule = readLines(ical, 'RRULE')[0];
  if (rrule) all.push(...expandRrule(rrule, start, lastDate));

  const exclusions = readExclusions(ical);

  const byDate = new Map<string, ScheduleOccurrence>();
  for (const occ of all) {
    if (occ.date < fromDate || (endFromEffective && occ.date > endFromEffective)) continue;
    if (isExcluded(occ, exclusions)) continue;
    if (!byDate.has(occ.date)) byDate.set(occ.date, occ);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(0, limit);
}
