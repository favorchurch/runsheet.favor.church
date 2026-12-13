/**
 * Batch create (batch-addition SPEC section 12): which "Create for" options
 * apply to a chosen Rock schedule and date, the runsheets each one creates,
 * and the server-side check of the Upcoming dates count. Pure; the server
 * actions feed it what Rock returns.
 */
import { growOccurrenceKey } from '@/lib/growRunsheets';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { ServiceType } from '@/lib/v3/schedule/scheduleCategory';
import { buildServiceTitle } from '@/lib/v3/services/serviceTitle';

/** All sessions on this date, Upcoming dates, or All remaining sessions of this course (Grow). */
export type BatchMode = 'sessions' | 'upcoming' | 'course';

export const BATCH_MODES: readonly BatchMode[] = ['sessions', 'upcoming', 'course'];

export const isBatchMode = (value: unknown): value is BatchMode =>
  typeof value === 'string' && (BATCH_MODES as readonly string[]).includes(value);

/** One runsheet a batch would create. */
export interface BatchRow {
  /** `<scheduleId>:<YYYY-MM-DD>`, stable across calls, used to retry single rows. */
  key: string;
  scheduleId: number;
  date: string;
  /** The schedule's start on that date, e.g. "9AM". */
  time: string;
  title: string;
}

/** A Rock schedule that occurs on the chosen date (as loadScheduleChoices returns it). */
export interface ScheduleOnDate {
  id: number;
  name: string;
  time: string;
}

export interface Occurrence {
  date: string;
  time: string;
}

export interface BatchOptions {
  /** Every session of the chosen service on the date, chosen one included; null when fewer than 2. */
  sessions: BatchRow[] | null;
  /** Non-Grow: the chosen schedule's dates from the chosen date on, at most MAX_UPCOMING; null when fewer than 2. */
  upcoming: { rows: BatchRow[]; max: number; defaultCount: number } | null;
  /** Grow: the course's remaining sessions from the chosen date on; null when fewer than 2. */
  course: BatchRow[] | null;
}

export const MIN_UPCOMING = 2;
export const DEFAULT_UPCOMING = 4;
/**
 * Rock lists a year of dates for an open-ended weekly schedule. A batch runs
 * in one request, one Rock create after another, so Upcoming dates offers at
 * most this many; New service again continues from the last one.
 */
export const MAX_UPCOMING = 12;

const TIME_TOKEN = /\b\d{1,2}(?::\d{2})?\s*(?:AM|PM)\b/gi;

/** A schedule name without its time, so "Sunday Service 9AM" and "Sunday Service 11AM" are one service. */
export function sessionBaseName(name: string): string {
  return name.replace(TIME_TOKEN, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function upcomingCountMessage(max: number): string {
  return `Enter a number from ${MIN_UPCOMING} to ${max}.`;
}

/** The count when it is a whole number from 2 to max, else the SPEC message. */
export function checkUpcomingCount(count: unknown, max: number): { ok: true; count: number } | { ok: false; error: string } {
  if (typeof count === 'number' && Number.isSafeInteger(count) && count >= MIN_UPCOMING && count <= max) {
    return { ok: true, count };
  }
  return { ok: false, error: upcomingCountMessage(Math.max(MIN_UPCOMING, max)) };
}

interface PlanInput {
  campus: RunsheetCampusCode;
  type: ServiceType;
  date: string;
  /** The chosen schedule; must be one of `onDate`. */
  scheduleId: number;
  /** Every schedule of this campus and type that occurs on the date. */
  onDate: ScheduleOnDate[];
  /** The chosen schedule's occurrences from the chosen date on, in date order. */
  occurrences: Occurrence[];
}

function row(input: PlanInput, schedule: { id: number; name: string }, date: string, time: string): BatchRow | null {
  const built = buildServiceTitle({ scheduleName: schedule.name, campus: input.campus, type: input.type, date, timeLabel: time });
  if (!built.ok) return null;
  return { key: growOccurrenceKey(schedule.id, date), scheduleId: schedule.id, date, time, title: built.title };
}

/** Rows with a usable title, one per title, in order. */
function distinct(rows: Array<BatchRow | null>): BatchRow[] {
  const seen = new Set<string>();
  return rows.filter((r): r is BatchRow => {
    if (!r || seen.has(r.title.toLowerCase())) return false;
    seen.add(r.title.toLowerCase());
    return true;
  });
}

/**
 * The batch options for a chosen schedule and date. An option that does not
 * apply is null. Nothing applies when the chosen schedule does not occur on
 * the date or its runsheet title cannot be built.
 */
export function planBatchOptions(input: PlanInput): BatchOptions {
  const none: BatchOptions = { sessions: null, upcoming: null, course: null };
  const chosen = input.onDate.find((s) => s.id === input.scheduleId);
  if (!chosen || !row(input, chosen, input.date, chosen.time)) return none;

  // The chosen schedule wins a same-title tie, so its row (and retry key) is always in the batch.
  const base = sessionBaseName(chosen.name);
  const same = input.onDate.filter((s) => sessionBaseName(s.name) === base);
  const order = (r: BatchRow) => same.findIndex((s) => s.id === r.scheduleId);
  const sessions = distinct([chosen, ...same.filter((s) => s !== chosen)].map((s) => row(input, s, input.date, s.time))).sort(
    (a, b) => order(a) - order(b),
  );

  // The chosen date counts as the first date, so the list must start on it.
  const dated = input.occurrences[0]?.date === input.date ? input.occurrences : [];
  const following = distinct(dated.map((o) => row(input, chosen, o.date, o.time)));
  const enough = following.length >= MIN_UPCOMING;
  const upcoming = following.slice(0, MAX_UPCOMING);

  return {
    sessions: sessions.length >= 2 ? sessions : null,
    upcoming:
      input.type !== 'grow' && enough
        ? { rows: upcoming, max: upcoming.length, defaultCount: Math.min(DEFAULT_UPCOMING, upcoming.length) }
        : null,
    course: input.type === 'grow' && enough ? following : null,
  };
}
