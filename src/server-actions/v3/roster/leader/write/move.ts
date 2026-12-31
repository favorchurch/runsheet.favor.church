import 'server-only';

import { assertCallerMaySend } from '@/auth0-hooks/server/callerSession';
import { moveProgress, standingOf, type Standing } from '@/lib/v3/roster/leader/write/writeRules';
import {
  MOVE_ADD_UNCONFIRMED,
  MOVE_NOT_ADDED,
  MOVE_PARTIAL,
  MOVE_PARTIAL_UNKNOWN,
  WRITE_CROSS_DAY,
  WRITE_DUPLICATE,
  WRITE_NOT_FOUND,
  WRITE_SAME_CELL,
  WRITE_STALE_REMOVED,
  WRITE_STALE_STATE,
} from '@/lib/v3/roster/leader/write/writeMessages';
import type { LeaderWriteResult, MoveRequest, MoveResult } from '@/lib/v3/roster/leader/write/writeTypes';
import { LeaderRockRefused } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { loadTeamStructure } from '@/server-actions/v3/roster/leader/read/teamStructure';
import { availabilityFailure, checkAvailability } from '@/server-actions/v3/roster/leader/write/availability';
import {
  readAliasIds,
  readAttendance,
  readCell,
  rereadLockedAssignment,
  withLockedAssignment,
} from '@/server-actions/v3/roster/leader/write/rockCells';
import { addPending, openOccurrence, removeAttendance } from '@/server-actions/v3/roster/leader/write/rockWrites';
import { sendConfirmation } from '@/server-actions/v3/roster/leader/write/sendConfirmation';
import { serviceGate } from '@/server-actions/v3/roster/leader/write/serviceGate';
import { refusalFailure, type WriteContext } from '@/server-actions/v3/roster/leader/write/writeRunner';

const describe = (error: unknown) => (error instanceof Error ? error.message.slice(0, 120) : error);

/**
 * Moves a person to another position or service on the same date: the new
 * assignment is added first (pending), and the original is removed only once
 * Rock shows the new one. Rock then sends its confirmation request for the new
 * assignment, so they are asked again. If the add did not
 * apply, or could not be checked, the original is never touched. If the add
 * applied and the removal did not, the answer is a partial that says, from
 * Rock read-back, which half applied. Remove the original to finish.
 */
export async function runMove(ctx: WriteContext, req: MoveRequest): Promise<LeaderWriteResult<MoveResult>> {
  const { team } = ctx;
  return withLockedAssignment(team.groupId, req.attendanceId, async (initial) => {
    const [reread, structure] = await Promise.all([
      rereadLockedAssignment(team.groupId, req.attendanceId, initial),
      loadTeamStructure(team, ctx.notices),
    ]);
    if (!reread.ok) return reread.failure;
    const from = reread.entry;
    // The move stays on the assignment's own day. A request that names another day is refused whole.
    if (req.date !== from.date) return { ok: false, kind: 'invalid', error: WRITE_CROSS_DAY };

    const origin = serviceGate(structure, ctx.today, from, true);
    if (!origin.ok) return origin.failure;
    const to = { locationId: req.toLocationId, scheduleId: req.toScheduleId, date: from.date };
    const target = serviceGate(structure, ctx.today, to, false);
    if (!target.ok) return target.failure;

    if (from.status !== 'needs-response' && from.status !== 'confirmed') {
      return { ok: false, kind: 'stale', error: from.status === null ? WRITE_STALE_REMOVED : WRITE_STALE_STATE, status: from.status };
    }
    if (from.personId === null) return { ok: false, kind: 'not-found', error: WRITE_NOT_FOUND };
    if (to.locationId === from.locationId && to.scheduleId === from.scheduleId) return { ok: false, kind: 'invalid', error: WRITE_SAME_CELL };

    const personId = from.personId;
    const [aliasIds, targetCell] = await Promise.all([readAliasIds(personId), readCell(team.groupId, to)]);
    const aliasSet = new Set(aliasIds);
    const held = standingOf(targetCell.attendances, aliasSet);
    if (held && held.status !== 'declined') {
      return { ok: false, kind: 'duplicate', error: WRITE_DUPLICATE, attendanceId: held.attendanceId, status: held.status };
    }
    // The entry being moved is going away, so it is not a conflict with its own move.
    const availability = await checkAvailability(
      team,
      aliasIds,
      { scheduleId: to.scheduleId, date: to.date, ...target.clock, timeZone: team.timeZone },
      new Set([from.attendanceId]),
    );
    const unavailable = availabilityFailure(availability, req.overrideConflicts);
    if (unavailable) return unavailable;

    // Check approval before the first write to Rock (and outside the catch block below).
    assertCallerMaySend([{ id: String(personId) }]);

    // Half one: add the new assignment.
    let addError: unknown = null;
    try {
      const occurrenceId = targetCell.occurrenceIds[0] ?? (await openOccurrence({ groupId: team.groupId, ...to }));
      await addPending(personId, occurrenceId);
    } catch (error) {
      addError = error;
      if (!(error instanceof LeaderRockRefused)) console.error('[v3-roster-leader] move add failed', describe(error));
    }
    let added: Standing | null | undefined;
    let addReadError: unknown = null;
    try {
      added = standingOf((await readCell(team.groupId, to)).attendances, aliasSet);
    } catch (error) {
      addReadError = error;
      if (!(error instanceof LeaderRockRefused)) console.error('[v3-roster-leader] move add read-back failed', describe(error));
      added = undefined;
    }

    if (added === undefined) {
      // The add cannot be checked, so the original stays: it is never removed on a guess.
      const unknown = moveProgress(undefined, from);
      const refused = [addError, addReadError].find((e): e is LeaderRockRefused => e instanceof LeaderRockRefused);
      if (refused) return refusalFailure(refused, unknown);
      return { ok: false, kind: 'unconfirmed', error: MOVE_ADD_UNCONFIRMED, move: unknown };
    }
    if (added?.status !== 'needs-response') {
      const move = moveProgress(added, from);
      if (addError instanceof LeaderRockRefused) return refusalFailure(addError, move);
      return { ok: false, kind: 'write-failed', error: MOVE_NOT_ADDED, move };
    }

    // Half two: remove the original, now that Rock shows the new assignment.
    let removeError: unknown = null;
    try {
      await removeAttendance(from.attendanceId);
    } catch (error) {
      removeError = error;
      if (!(error instanceof LeaderRockRefused)) console.error('[v3-roster-leader] move remove failed', describe(error));
    }
    let original: Awaited<ReturnType<typeof readAttendance>> | undefined;
    let originalReadError: unknown = null;
    try {
      original = await readAttendance(from.attendanceId);
    } catch (error) {
      originalReadError = error;
      if (!(error instanceof LeaderRockRefused)) console.error('[v3-roster-leader] move remove read-back failed', describe(error));
      original = undefined;
    }

    const move = moveProgress(added, original);
    if (move.originalRemoved === true) {
      // The confirmation goes out only for a finished move: a partial one must not ask the person about a half-moved assignment.
      const saved = { action: 'move', fromAttendanceId: from.attendanceId, attendanceId: added.attendanceId, status: 'needs-response' } as const;
      return (await sendConfirmation(saved, personId)) ?? { ok: true, replayed: false, data: { ...saved, confirmation: 'sent' } };
    }
    const refused = [removeError, originalReadError].find((e): e is LeaderRockRefused => e instanceof LeaderRockRefused);
    if (refused) return refusalFailure(refused, move);
    return { ok: false, kind: 'partial', error: move.originalRemoved === null ? MOVE_PARTIAL_UNKNOWN : MOVE_PARTIAL, move };
  });
}
