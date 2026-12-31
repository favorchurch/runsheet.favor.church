import { normalizeDuration } from './duration';
import { walkRows, type TimingRow, type Walk } from './sections';
import type { RippleResult } from './types';

export { normalizeDuration };

interface TimedRow extends TimingRow {
  id: number;
}

export interface PlannedTimes {
  id: number;
  plannedStartMinutes: number;
  plannedEndMinutes: number;
  /** Set only when the row stops being live before its planned end (see walkRows). */
  liveEndMinutes?: number;
}

/** A walked row's times in the shape an activity carries them. */
function timesOf(walked: Walk['rows'][number]): Omit<PlannedTimes, 'id'> {
  const { plannedStartMinutes, plannedEndMinutes, liveEndMinutes } = walked;
  return {
    plannedStartMinutes,
    plannedEndMinutes,
    ...(liveEndMinutes === plannedEndMinutes ? {} : { liveEndMinutes }),
  };
}

/** Each row's planned times from the service start, and the runsheet's planned end (see walkRows). */
export function planTimes(
  rows: readonly TimedRow[],
  serviceStartMinutes: number,
): { times: PlannedTimes[]; plannedEndMinutes: number } {
  const walk = walkRows(rows, serviceStartMinutes);
  return { times: walk.rows.map((walked, index) => ({ id: rows[index].id, ...timesOf(walked) })), plannedEndMinutes: walk.plannedEndMinutes };
}

export function computePlannedTimes(rows: readonly TimedRow[], serviceStartMinutes: number): PlannedTimes[] {
  return planTimes(rows, serviceStartMinutes).times;
}

/**
 * What changing one activity's duration does to the rest of the plan. Pure: the plan is not changed.
 * Returns null when the activity is not in the plan. A heading takes no time, so nothing changes it.
 */
export function computeRipple(
  plan: { serviceStartMinutes: number; activities: readonly TimedRow[] },
  itemId: number,
  newDuration: number,
): RippleResult | null {
  const index = plan.activities.findIndex((activity) => activity.id === itemId);
  if (index < 0) return null;

  const row = plan.activities[index];
  const duration = row.section ? 0 : normalizeDuration(newDuration);
  const before = walkRows(plan.activities, plan.serviceStartMinutes);
  const after = walkRows(
    plan.activities.map((activity, i) => (i === index ? { ...activity, durationMinutes: duration } : activity)),
    plan.serviceStartMinutes,
  );
  const newStartMinutes = after.rows[index].plannedStartMinutes;

  return {
    itemId,
    newStartMinutes,
    newEndMinutes: newStartMinutes + duration,
    movedCount: plan.activities.filter(
      (activity, i) => i > index && !activity.section && after.rows[i].plannedStartMinutes !== before.rows[i].plannedStartMinutes,
    ).length,
    newPlannedEndMinutes: after.plannedEndMinutes,
    deltaMinutes: row.section ? 0 : duration - normalizeDuration(row.durationMinutes),
  };
}
