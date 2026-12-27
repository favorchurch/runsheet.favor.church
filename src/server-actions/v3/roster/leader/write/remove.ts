import 'server-only';

import {
  WRITE_FAILED,
  WRITE_STALE_REMOVED,
  WRITE_UNCONFIRMED,
} from '@/lib/v3/roster/leader/write/writeMessages';
import type { LeaderWriteResult, RemoveRequest, RemoveResult } from '@/lib/v3/roster/leader/write/writeTypes';
import { LeaderRockRefused } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { loadTeamStructure } from '@/server-actions/v3/roster/leader/read/teamStructure';
import {
  readAttendance,
  rereadLockedAssignment,
  withLockedAssignment,
} from '@/server-actions/v3/roster/leader/write/rockCells';
import { removeAttendance } from '@/server-actions/v3/roster/leader/write/rockWrites';
import { serviceGate } from '@/server-actions/v3/roster/leader/write/serviceGate';
import { refusalFailure, type WriteContext } from '@/server-actions/v3/roster/leader/write/writeRunner';

/**
 * Unschedules one entry, whatever its state (a declined entry stays until a
 * leader removes it). Only the targeted attendance is written. An entry that is
 * already removed is stale, not a second success.
 */
export async function runRemove(ctx: WriteContext, req: RemoveRequest): Promise<LeaderWriteResult<RemoveResult>> {
  return withLockedAssignment(ctx.team.groupId, req.attendanceId, async (initial) => {
    const [reread, structure] = await Promise.all([
      rereadLockedAssignment(ctx.team.groupId, req.attendanceId, initial),
      loadTeamStructure(ctx.team, ctx.notices),
    ]);
    if (!reread.ok) return reread.failure;
    const entry = reread.entry;
    const gate = serviceGate(structure, ctx.today, entry, true);
    if (!gate.ok) return gate.failure;
    if (entry.status === null) return { ok: false, kind: 'stale', error: WRITE_STALE_REMOVED, status: null };

    let writeFailed = false;
    try {
      await removeAttendance(entry.attendanceId);
    } catch (error) {
      if (error instanceof LeaderRockRefused) return refusalFailure(error);
      writeFailed = true;
      console.error('[v3-roster-leader] remove write failed', error instanceof Error ? error.message.slice(0, 120) : error);
    }

    let after;
    try {
      after = await readAttendance(entry.attendanceId);
    } catch (error) {
      if (error instanceof LeaderRockRefused) return refusalFailure(error);
      console.error('[v3-roster-leader] remove read-back failed', error instanceof Error ? error.message.slice(0, 120) : error);
      return { ok: false, kind: 'unconfirmed', error: WRITE_UNCONFIRMED };
    }
    if (after === null || after.status === null) {
      return { ok: true, replayed: false, data: { action: 'remove', attendanceId: entry.attendanceId } };
    }
    return writeFailed ? { ok: false, kind: 'write-failed', error: WRITE_FAILED } : { ok: false, kind: 'unconfirmed', error: WRITE_UNCONFIRMED };
  });
}
