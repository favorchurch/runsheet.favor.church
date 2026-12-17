import 'server-only';

import { rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import { LeaderRockRefused, refusalStatus } from '@/server-actions/v3/roster/leader/read/leaderRockReads';

/**
 * The Group Scheduler writes. A 401 or 403 is thrown as a LeaderRockRefused
 * naming `<METHOD> <path>`, and no other path is tried: the refusal is the answer.
 */
async function refusing<T>(call: string, send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (error) {
    const status = refusalStatus(error);
    if (status !== null) throw new LeaderRockRefused(call, status);
    throw error;
  }
}

/**
 * Asks the person to serve: Rock's pending scheduling path (RequestedToAttend,
 * not yet ScheduledToAttend, RSVP unknown). Rock sends its normal confirmation
 * request from it. The confirmed variant is never used here. On a person who
 * already holds a row in the occurrence Rock reuses that row, so it also serves
 * as the re-request.
 */
export function addPending(personId: number, occurrenceId: number): Promise<unknown> {
  return refusing('PUT /Attendances/ScheduledPersonAddPending', () =>
    rockPut('/Attendances/ScheduledPersonAddPending', { personId, attendanceOccurrenceId: occurrenceId }),
  );
}

/** Marks the person's own pending request accepted, as Rock's Accept does. */
export function confirmAttendance(attendanceId: number): Promise<unknown> {
  return refusing('PUT /Attendances/ScheduledPersonConfirm', () =>
    rockPut('/Attendances/ScheduledPersonConfirm', { attendanceId }),
  );
}

/** Unschedules: Rock keeps the row with both flags false, which is no assignment. */
export function removeAttendance(attendanceId: number): Promise<unknown> {
  return refusing('PUT /Attendances/ScheduledPersonRemove', () =>
    rockPut('/Attendances/ScheduledPersonRemove', { attendanceId }),
  );
}

/** Opens the Group Scheduler slot (team, position, service, date) and returns its occurrence id. */
export async function openOccurrence(slot: { groupId: number; locationId: number; scheduleId: number; date: string }): Promise<number> {
  const created: unknown = await refusing('POST /AttendanceOccurrences', () =>
    rockPost('/AttendanceOccurrences', {
      GroupId: slot.groupId,
      LocationId: slot.locationId,
      ScheduleId: slot.scheduleId,
      OccurrenceDate: `${slot.date}T00:00:00`,
    }),
  );
  const id = Number(typeof created === 'object' && created !== null ? (created as { Id?: unknown }).Id : created);
  if (!Number.isInteger(id) || id <= 0) throw new Error('Rock did not return the new schedule slot');
  return id;
}
