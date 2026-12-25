/**
 * What the Timeline says on a section heading (runsheet 255, DESIGN.md A1), and which heading stays on
 * the page while Earlier is hidden. Times come from the one walk (walkRows, through sectionState).
 */
import { formatShift } from '@/lib/v3/plan/duration';
import { sectionState, type TimingRow } from '@/lib/v3/plan/sections';
import { setTimeText } from '../read/classicTimes';

export interface HeadingTimes {
  /** "Ends 9:15 AM", "20 min", or nothing for a section with no set time. */
  setTime: string;
  /** "3 min over" or "3 min free" when the rows do not fill the set time, else nothing. For editors only. */
  off: string;
}

/** The set time of the heading at `index`. `serviceStartMinutes` is on the reader's clock. */
export function headingTimes(rows: readonly TimingRow[], index: number, serviceStartMinutes: number): HeadingTimes {
  const state = sectionState(rows, index);
  if (!state) return { setTime: '', off: '' };
  const { timing, overMinutes, freeMinutes } = state;
  return {
    setTime: setTimeText(timing, serviceStartMinutes),
    off: overMinutes > 0 ? `${formatShift(overMinutes)} over` : freeMinutes > 0 ? `${formatShift(freeMinutes)} free` : '',
  };
}

/**
 * The index of the heading that folding the first `elapsed` rows would hide from the first row still
 * shown, or -1. A heading that is itself that first row needs no other above it.
 */
export function foldedHeadingIndex(rows: readonly TimingRow[], elapsed: number): number {
  if (rows[elapsed]?.section) return -1;
  let index = elapsed - 1;
  while (index >= 0 && !rows[index].section) index--;
  return index;
}
