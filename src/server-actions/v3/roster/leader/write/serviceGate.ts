import 'server-only';

import type { GridPosition } from '@/lib/v3/roster/leader/leaderTypes';
import { scheduleClock, scheduleRunsOn, type ScheduleRecord } from '@/lib/v3/roster/leader/scheduleDates';
import { isPastDate } from '@/lib/v3/roster/leader/write/writeRules';
import { WRITE_NOT_FOUND, WRITE_NOT_RUNNING, WRITE_PAST } from '@/lib/v3/roster/leader/write/writeMessages';
import type { LeaderWriteFailure } from '@/lib/v3/roster/leader/write/writeTypes';
import type { TeamStructure } from '@/server-actions/v3/roster/leader/read/teamStructure';

export type ServiceGate =
  | { ok: true; position: GridPosition; schedule: ScheduleRecord; clock: { startTime: string | null; endTime: string | null } }
  | { ok: false; failure: LeaderWriteFailure };

/**
 * Whether a service can be written to: not past, a position the team really
 * has wired to the schedule, and a schedule that is active and runs on that
 * date (so a #246 excluded date or a switched-off schedule refuses). A
 * position or service the team does not have is not found, as on the reads,
 * unless the entry `existing` already sits there: then it is no longer running.
 */
export function serviceGate(
  structure: TeamStructure,
  today: string,
  slot: { locationId: number; scheduleId: number; date: string },
  existing: boolean,
): ServiceGate {
  if (isPastDate(slot.date, today)) return { ok: false, failure: { ok: false, kind: 'past', error: WRITE_PAST } };
  const position = structure.positions.find((p) => p.locationId === slot.locationId);
  const schedule = structure.schedules.get(slot.scheduleId);
  if (!position || !schedule || !position.scheduleIds.includes(schedule.id)) {
    return existing
      ? { ok: false, failure: { ok: false, kind: 'not-running', error: WRITE_NOT_RUNNING } }
      : { ok: false, failure: { ok: false, kind: 'not-found', error: WRITE_NOT_FOUND } };
  }
  if (!scheduleRunsOn(schedule, slot.date)) return { ok: false, failure: { ok: false, kind: 'not-running', error: WRITE_NOT_RUNNING } };
  return { ok: true, position, schedule, clock: scheduleClock(schedule) };
}
