/**
 * What the Table says on a section heading (runsheet 255, DESIGN.md A1). A heading takes no time: its Duration
 * cell holds the set time, and nothing typed there.
 */
import { headingTimes, type HeadingTimes } from '../timeline/heading';
import type { TimingRow } from '@/lib/v3/plan/sections';

/** Why a paste on a heading's Duration did not go in. */
export const SET_TIME_HINT = 'A section takes no minutes. Set its time in Section timing.';
/** Why a paste on a heading that only the draft holds did not go in. */
export const UNSAVED_HEADING_HINT = 'A new section takes people and notes after Save.';

/**
 * Each heading's set time and "over" or "free", by row id. A row `gone` answers for is struck through until Save:
 * it counts in no section's time, and a gone heading shows its own set time only.
 */
export function tableHeadings<T extends TimingRow & { id: number }>(rows: readonly T[], gone: (row: T) => boolean, serviceStartMinutes: number): Map<number, HeadingTimes> {
  const live = rows.filter((row) => !gone(row));
  const times = new Map<number, HeadingTimes>();
  live.forEach((row, index) => {
    if (row.section) times.set(row.id, headingTimes(live, index, serviceStartMinutes));
  });
  for (const row of rows) {
    if (row.section && !times.has(row.id)) times.set(row.id, { setTime: headingTimes([row], 0, serviceStartMinutes).setTime, off: '' });
  }
  // The column is narrow: "Ends 9:15 AM" breaks after "Ends", never between the time and AM.
  for (const [id, one] of times) times.set(id, { ...one, setTime: one.setTime.replace(/ (?=[AP]M$)/, '\xa0') });
  return times;
}
