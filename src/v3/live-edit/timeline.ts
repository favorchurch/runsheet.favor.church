import { getSegmentProgress, type CampusClock } from '@/lib/runsheetLiveProgress';
import type { PlanActivity } from '@/lib/v3/plan/types';
import { formatClock } from '@/v3/workspace/model';

type Planned = Pick<PlanActivity, 'plannedStartMinutes' | 'plannedEndMinutes' | 'liveEndMinutes' | 'section'>;

const liveEnd = (row: Planned) => row.liveEndMinutes ?? row.plannedEndMinutes;

/**
 * How many rows from the top have elapsed: the live mark has left them (their planned end, or
 * sooner when what follows has started). Planned times only; a service that runs late still reads as
 * elapsed by the plan. Zero when the runsheet is not dated on the clock's day. walkRows keeps live
 * ends from going backwards, so elapsed rows are always a block at the top. The block ends with an
 * activity: the heading of the running section is not counted before any of its rows.
 */
export function elapsedCount(activities: ReadonlyArray<Planned>, dateKey: string | null, clock: CampusClock | null): number {
  const first = activities.findIndex((a) => getSegmentProgress(dateKey, a.plannedStartMinutes, liveEnd(a), clock) !== 'past');
  let count = first < 0 ? activities.length : first;
  while (count > 0 && activities[count - 1].section) count--;
  return count;
}

/** "10 activities, 8:00 AM to 9:44 AM". Headings are not counted. */
export function earlierSummary(elapsed: ReadonlyArray<Planned>): string {
  const rows = elapsed.filter((row) => !row.section);
  const count = rows.length;
  const start = rows[0]?.plannedStartMinutes ?? 0;
  // A row the next section's start cut off can end before it began; the span never does.
  const end = count > 0 ? Math.max(start, liveEnd(rows[count - 1])) : start;
  return `${count} ${count === 1 ? 'activity' : 'activities'}, ${formatClock(start)} to ${formatClock(end)}`;
}

/** The campus clock label, with context when activities have elapsed. */
export function campusTimeLine(minutes: number, campusName: string, elapsed: number): string {
  const time = `${formatClock(Math.floor(minutes))} ${campusName} time.`;
  return elapsed > 0 ? `${time} Activities above were planned for earlier.` : time;
}
