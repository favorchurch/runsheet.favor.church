import { durationSeconds, formatDuration } from '@/lib/v3/plan/duration';
import { computeRipple } from '@/lib/v3/plan/timeline';
import type { PlanActivity } from '@/lib/v3/plan/types';
import { formatClock } from '@/v3/workspace/model';

export interface RippleText {
  /** "Starts 9:44 AM, ends 10:31 AM. Start time follows the activities before it." */
  lead: string;
  /** "The 2 activities after this move 2 min later. Planned end is now 10:48 AM." Null when nothing moves. */
  effect: string | null;
}

/**
 * The knock-on effect of a duration change, shown in place under the stepper (SPEC "Editing", D06):
 * the activity's new start and end, how many later activities move and by how much, and the new
 * planned end. Measured from `baselineMinutes`, the duration when the editor opened.
 */
export function rippleText(
  rows: readonly Pick<PlanActivity, 'id' | 'durationMinutes'>[],
  serviceStartMinutes: number,
  itemId: number,
  baselineMinutes: number,
  minutes: number,
): RippleText | null {
  const before = rows.map((row) => (row.id === itemId ? { ...row, durationMinutes: baselineMinutes } : row));
  const ripple = computeRipple({ serviceStartMinutes, activities: before }, itemId, minutes);
  if (!ripple) return null;
  const first = rows[0]?.id === itemId;
  const lead = `Starts ${formatClock(ripple.newStartMinutes)}, ends ${formatClock(ripple.newEndMinutes)}. ${
    first ? 'Start time is the service start.' : 'Start time follows the activities before it.'
  }`;
  // Compared in whole seconds, so float noise from 3:17-style durations never reads as a move.
  const deltaSeconds = durationSeconds(Math.abs(ripple.deltaMinutes));
  if (deltaSeconds === 0) return { lead, effect: null };
  const end = `Planned end is now ${formatClock(ripple.newPlannedEndMinutes)}.`;
  if (ripple.movedCount === 0) return { lead, effect: end };
  const n = ripple.movedCount;
  const shift = `${formatDuration(deltaSeconds / 60)} ${ripple.deltaMinutes > 0 ? 'later' : 'earlier'}`;
  const moved = n === 1 ? `The 1 activity after this moves ${shift}.` : `The ${n} activities after this move ${shift}.`;
  return { lead, effect: `${moved} ${end}` };
}
