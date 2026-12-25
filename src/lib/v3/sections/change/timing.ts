/** A section cannot be set to end at or before its own start. Times come from the one walk. */
import { durationSeconds } from '@/lib/v3/plan/duration';
import { sectionState, type TimingRow } from '@/lib/v3/plan/sections';

/** The first heading among `ids` whose set end is not after its own start, or null. */
export function endsTooEarly(rows: ReadonlyArray<TimingRow & { id: number }>, ids: ReadonlySet<number>): number | null {
  for (const [index, row] of rows.entries()) {
    if (!ids.has(row.id)) continue;
    const state = sectionState(rows, index);
    if (state && state.setEndMinutes !== null && durationSeconds(state.setEndMinutes) <= durationSeconds(state.startMinutes)) return row.id;
  }
  return null;
}

export function endTooEarlyError(title: string): string {
  return `“${title || 'This section'}” would end at or before it starts.`;
}
