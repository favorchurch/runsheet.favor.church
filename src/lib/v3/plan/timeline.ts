import type { RippleResult } from './types';

interface TimedRow {
  id: number;
  durationMinutes: number;
}

export interface PlannedTimes {
  id: number;
  plannedStartMinutes: number;
  plannedEndMinutes: number;
}

/** Clamps a stored duration to a usable number of minutes (negative or junk counts as 0). */
export function normalizeDuration(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Walks the activities in order from the service start, as the runsheet grid does:
 * each activity starts when the previous one ends.
 */
export function computePlannedTimes(rows: readonly TimedRow[], serviceStartMinutes: number): PlannedTimes[] {
  let clock = serviceStartMinutes;
  return rows.map((row) => {
    const start = clock;
    clock += normalizeDuration(row.durationMinutes);
    return { id: row.id, plannedStartMinutes: start, plannedEndMinutes: clock };
  });
}

/**
 * What changing one activity's duration does to the rest of the plan. Pure: the plan is not changed.
 * Returns null when the activity is not in the plan.
 */
export function computeRipple(
  plan: { serviceStartMinutes: number; activities: readonly TimedRow[] },
  itemId: number,
  newDuration: number,
): RippleResult | null {
  const index = plan.activities.findIndex((activity) => activity.id === itemId);
  if (index < 0) return null;

  const times = computePlannedTimes(plan.activities, plan.serviceStartMinutes);
  const oldDuration = normalizeDuration(plan.activities[index].durationMinutes);
  const duration = normalizeDuration(newDuration);
  const deltaMinutes = duration - oldDuration;
  const newStartMinutes = times[index].plannedStartMinutes;
  const oldPlannedEnd = times[times.length - 1].plannedEndMinutes;

  return {
    itemId,
    newStartMinutes,
    newEndMinutes: newStartMinutes + duration,
    movedCount: deltaMinutes === 0 ? 0 : plan.activities.length - index - 1,
    newPlannedEndMinutes: oldPlannedEnd + deltaMinutes,
    deltaMinutes,
  };
}
