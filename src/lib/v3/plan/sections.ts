/**
 * Section headings (runsheet 255) and the one walk that turns rows into times.
 *
 * A row is a heading when its SECTION attribute holds a value. Its section runs to the next heading,
 * or to the end of the runsheet. A heading takes no time. A section with a set time ends when it
 * says: what follows starts at that end, however long the rows in it run.
 *
 * Relative imports only (scripts run this through ts-node).
 */
import { SECTION_ATTRIBUTE_KEY } from '../../../constants/runsheetColumns';
import { MAX_DURATION_MINUTES, durationSeconds, durationToStored, normalizeDuration, secondsToMinutes } from './duration';

export const SECTION_FIELD_KEY = SECTION_ATTRIBUTE_KEY;

/** `end` is minutes after the runsheet's start, never a clock time. */
export type SectionTiming = { kind: 'none' } | { kind: 'end'; minutes: number } | { kind: 'length'; minutes: number };

const TIMED = /^(end|length):(\d{1,4}(?:\.\d+)?)$/;

/**
 * A stored SECTION value: 'none', 'end:75' or 'length:20'. Empty or missing is an ordinary activity
 * (undefined). Anything else that is not empty is a section with no set time.
 */
export function parseSection(raw: string | null | undefined): SectionTiming | undefined {
  const value = raw?.trim();
  if (!value) return undefined;
  const match = TIMED.exec(value);
  if (!match || Number(match[2]) > MAX_DURATION_MINUTES) return { kind: 'none' };
  return { kind: match[1] as 'end' | 'length', minutes: Number(match[2]) };
}

/** The form stored in Rock; '' for an ordinary activity. */
export function sectionToStored(timing: SectionTiming | undefined): string {
  if (!timing) return '';
  return timing.kind === 'none' ? 'none' : `${timing.kind}:${durationToStored(timing.minutes)}`;
}

/** Whether a value is exactly what sectionToStored writes. */
export function isStoredSection(value: string): boolean {
  return sectionToStored(parseSection(value)) === value;
}

export interface TimingRow {
  durationMinutes: number;
  /** Set on a heading. Its durationMinutes is ignored. */
  section?: SectionTiming;
}

export interface RowTimes {
  plannedStartMinutes: number;
  plannedEndMinutes: number;
  /**
   * The row is live from plannedStartMinutes until this, and has elapsed from then on: its planned end,
   * or sooner when a later row (or the runsheet's planned end) starts first. It can be before the start:
   * such a row is never live.
   */
  liveEndMinutes: number;
}

export interface Walk {
  /** One entry per row, in the rows' order. */
  rows: RowTimes[];
  /** The last section's set end when it has one, else the end of the last row. */
  plannedEndMinutes: number;
}

/**
 * The only code that turns rows into times. Rows of a section that runs over keep their own times,
 * which then overlap what follows. liveEndMinutes never goes backwards down the list, so elapsed rows
 * are always a block at the top and at most one row is live.
 */
export function walkRows(rows: readonly TimingRow[], serviceStartMinutes: number): Walk {
  let clock = serviceStartMinutes;
  let setEnd: number | null = null;
  const times = rows.map((row): RowTimes => {
    const { section } = row;
    if (section) {
      clock = setEnd ?? clock;
      if (section.kind === 'none') setEnd = null;
      else setEnd = (section.kind === 'end' ? serviceStartMinutes : clock) + section.minutes;
      return { plannedStartMinutes: clock, plannedEndMinutes: clock, liveEndMinutes: clock };
    }
    const start = clock;
    clock += normalizeDuration(row.durationMinutes);
    return { plannedStartMinutes: start, plannedEndMinutes: clock, liveEndMinutes: clock };
  });
  const plannedEndMinutes = setEnd ?? clock;
  let nextStart = plannedEndMinutes;
  for (let i = times.length - 1; i >= 0; i--) {
    times[i].liveEndMinutes = Math.min(times[i].plannedEndMinutes, nextStart);
    nextStart = Math.min(nextStart, times[i].plannedStartMinutes);
  }
  return { rows: times, plannedEndMinutes };
}

/** The rows under the heading at `index`, up to the next heading. Empty when that row is not a heading. */
export function sectionRows<T extends TimingRow>(rows: readonly T[], index: number): T[] {
  if (!rows[index]?.section) return [];
  let end = index + 1;
  while (end < rows.length && !rows[end].section) end++;
  return rows.slice(index + 1, end);
}

export interface SectionState {
  timing: SectionTiming;
  /** Where the section starts, in minutes after the runsheet's start. */
  startMinutes: number;
  /** When it is set to end, in minutes after the runsheet's start. Null with no set time. */
  setEndMinutes: number | null;
  /** How far its rows run past the set end, a late start included. Never negative. */
  overMinutes: number;
  /** Time left before the set end. Never negative. */
  freeMinutes: number;
}

/** The set time of the section headed by the row at `index`, or null when that row is not a heading. */
export function sectionState(rows: readonly TimingRow[], index: number): SectionState | null {
  const timing = rows[index]?.section;
  if (!timing) return null;
  const times = walkRows(rows, 0).rows;
  const startMinutes = times[index].plannedStartMinutes;
  const lastEnd = times[index + sectionRows(rows, index).length].plannedEndMinutes;
  if (timing.kind === 'none') return { timing, startMinutes, setEndMinutes: null, overMinutes: 0, freeMinutes: 0 };
  const setEndMinutes = timing.kind === 'end' ? timing.minutes : startMinutes + timing.minutes;
  return {
    timing,
    startMinutes,
    setEndMinutes,
    // Whole seconds, so float noise from 3:17-style durations is never "over".
    overMinutes: secondsToMinutes(durationSeconds(lastEnd - setEndMinutes)),
    freeMinutes: secondsToMinutes(durationSeconds(setEndMinutes - lastEnd)),
  };
}
