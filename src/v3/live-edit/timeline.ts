import { getSegmentProgress, type CampusClock } from '@/lib/runsheetLiveProgress';
import type { PlanActivity } from '@/lib/v3/plan/types';
import { formatClock } from '@/v3/workspace/model';

type Planned = Pick<PlanActivity, 'plannedStartMinutes' | 'plannedEndMinutes'>;

/**
 * How many activities from the top have elapsed: their planned end is at or before the campus
 * clock. Planned times only; a service that runs late still reads as elapsed by the plan. Zero when
 * the runsheet is not dated on the clock's day. Planned times never go backwards, so elapsed
 * activities are always a block at the top.
 */
export function elapsedCount(activities: ReadonlyArray<Planned>, dateKey: string | null, clock: CampusClock | null): number {
  const first = activities.findIndex((a) => getSegmentProgress(dateKey, a.plannedStartMinutes, a.plannedEndMinutes, clock) !== 'past');
  return first < 0 ? activities.length : first;
}

/** "10 activities, 8:00 AM to 9:44 AM". */
export function earlierSummary(elapsed: ReadonlyArray<Planned>): string {
  const count = elapsed.length;
  const start = elapsed[0]?.plannedStartMinutes ?? 0;
  const end = elapsed[count - 1]?.plannedEndMinutes ?? 0;
  return `${count} ${count === 1 ? 'activity' : 'activities'}, ${formatClock(start)} to ${formatClock(end)}`;
}

/** The campus clock label, with context when activities have elapsed. */
export function campusTimeLine(minutes: number, campusName: string, elapsed: number): string {
  const time = `${formatClock(Math.floor(minutes))} ${campusName} time.`;
  return elapsed > 0 ? `${time} Activities above were planned for earlier.` : time;
}
