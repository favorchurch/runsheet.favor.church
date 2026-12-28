import 'server-only';

import { assertCallerMaySend } from '@/auth0-hooks/server/callerSession';
import { standingOf } from '@/lib/v3/roster/leader/write/writeRules';
import {
  WRITE_DUPLICATE,
  WRITE_FAILED,
  WRITE_PERSON_NOT_FOUND,
  WRITE_UNCONFIRMED,
} from '@/lib/v3/roster/leader/write/writeMessages';
import type { AssignRequest, AssignResult, LeaderWriteResult } from '@/lib/v3/roster/leader/write/writeTypes';
import { rosterLockKey, withWriteLock } from '@/server-actions/internal/writeLock';
import { loadTeamStructure } from '@/server-actions/v3/roster/leader/read/teamStructure';
import { LeaderRockRefused } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { availabilityFailure, checkAvailability } from '@/server-actions/v3/roster/leader/write/availability';
import { readActivePerson, readAliasIds, readCell } from '@/server-actions/v3/roster/leader/write/rockCells';
import { addPending, openOccurrence } from '@/server-actions/v3/roster/leader/write/rockWrites';
import { sendConfirmation } from '@/server-actions/v3/roster/leader/write/sendConfirmation';
import { serviceGate } from '@/server-actions/v3/roster/leader/write/serviceGate';
import { refusalFailure, type WriteContext } from '@/server-actions/v3/roster/leader/write/writeRunner';

/**
 * Puts a person into a position at a service as a pending request, then has
 * Rock send its confirmation request (an unsent one is its own outcome). Occupied cells append. The person holding the
 * position already is refused as a duplicate (a declined row is the same row
 * asked again). Rock is read back after the write and the answer is what it holds.
 */
export async function runAssign(ctx: WriteContext, req: AssignRequest): Promise<LeaderWriteResult<AssignResult>> {
  const { team } = ctx;
  const slot = { locationId: req.locationId, scheduleId: req.scheduleId, date: req.date };
  return withWriteLock(rosterLockKey(team.groupId, req.date), async () => {
    // None of these depends on another, so they are read together and judged in the same order as before.
    const [structure, person, aliasIds, cell] = await Promise.all([
      loadTeamStructure(team, ctx.notices),
      readActivePerson(req.personId),
      readAliasIds(req.personId),
      readCell(team.groupId, slot),
    ]);
    const gate = serviceGate(structure, ctx.today, slot, false);
    if (!gate.ok) return gate.failure;
    if (!person) return { ok: false, kind: 'not-found', error: WRITE_PERSON_NOT_FOUND };
    const aliasSet = new Set(aliasIds);
    const held = standingOf(cell.attendances, aliasSet);
    if (held && held.status !== 'declined') {
      return { ok: false, kind: 'duplicate', error: WRITE_DUPLICATE, attendanceId: held.attendanceId, status: held.status };
    }

    const availability = await checkAvailability(team, aliasIds, { scheduleId: req.scheduleId, date: req.date, ...gate.clock, timeZone: team.timeZone }, new Set());
    const unavailable = availabilityFailure(availability, req.overrideConflicts);
    if (unavailable) return unavailable;

    // Check approval before the first write to Rock (and outside the catch block below).
    assertCallerMaySend([{ id: String(req.personId) }]);

    let writeFailed = false;
    try {
      const occurrenceId = cell.occurrenceIds[0] ?? (await openOccurrence({ groupId: team.groupId, ...slot }));
      await addPending(req.personId, occurrenceId);
    } catch (error) {
      if (error instanceof LeaderRockRefused) return refusalFailure(error);
      writeFailed = true;
      console.error('[v3-roster-leader] assign write failed', error instanceof Error ? error.message.slice(0, 120) : error);
    }

    // Rock is the source of truth: report what it now holds, never the request.
    let after;
    try {
      after = standingOf((await readCell(team.groupId, slot)).attendances, aliasSet);
    } catch (error) {
      if (error instanceof LeaderRockRefused) return refusalFailure(error);
      console.error('[v3-roster-leader] assign read-back failed', error instanceof Error ? error.message.slice(0, 120) : error);
      return { ok: false, kind: 'unconfirmed', error: WRITE_UNCONFIRMED };
    }
    if (after?.status === 'needs-response') {
      const saved = { action: 'assign', attendanceId: after.attendanceId, personId: req.personId, status: 'needs-response' } as const;
      // Adding the person sends nothing: Rock's send call is what asks them to confirm.
      return (await sendConfirmation(saved, req.personId)) ?? { ok: true, replayed: false, data: { ...saved, confirmation: 'sent' } };
    }
    return writeFailed ? { ok: false, kind: 'write-failed', error: WRITE_FAILED } : { ok: false, kind: 'unconfirmed', error: WRITE_UNCONFIRMED };
  });
}
