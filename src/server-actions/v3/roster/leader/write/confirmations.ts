import 'server-only';

import {
  WRITE_FAILED,
  WRITE_NOT_FOUND,
  WRITE_STALE_REMOVED,
  WRITE_STALE_STATE,
  WRITE_UNCONFIRMED,
} from '@/lib/v3/roster/leader/write/writeMessages';
import type {
  LeaderWriteFailure,
  LeaderWriteResult,
  MarkAcceptedRequest,
  MarkAcceptedResult,
  ResendRequest,
  ResendResult,
} from '@/lib/v3/roster/leader/write/writeTypes';
import type { AssignmentStatus } from '@/lib/v3/roster/rosterModel';
import { LeaderRockRefused } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { loadTeamStructure } from '@/server-actions/v3/roster/leader/read/teamStructure';
import { availabilityFailure, checkAvailability } from '@/server-actions/v3/roster/leader/write/availability';
import { loadAssignment, readAliasIds, readAttendance, type LoadedAssignment } from '@/server-actions/v3/roster/leader/write/rockCells';
import { addPending, confirmAttendance } from '@/server-actions/v3/roster/leader/write/rockWrites';
import { serviceGate } from '@/server-actions/v3/roster/leader/write/serviceGate';
import { refusalFailure, type WriteContext } from '@/server-actions/v3/roster/leader/write/writeRunner';

const stale = (status: AssignmentStatus | null): LeaderWriteFailure => ({
  ok: false,
  kind: 'stale',
  error: status === null ? WRITE_STALE_REMOVED : WRITE_STALE_STATE,
  status,
});

type Prepared = { ok: true; entry: LoadedAssignment; personId: number } | { ok: true; entry: LoadedAssignment; personId: null; noop: true } | { ok: false; failure: LeaderWriteFailure };

/**
 * The entry a confirmation action works on: the team's own, on a service that
 * can still change, still waiting on the person, and (rechecked now) with a
 * person who is not blacked out and has no overlapping assignment. `acceptedIsNoop`
 * makes an already accepted entry a success that writes nothing.
 */
async function prepare(
  ctx: WriteContext,
  req: { attendanceId: number; overrideConflicts?: boolean },
  acceptedIsNoop: boolean,
): Promise<Prepared> {
  const entry = await loadAssignment(ctx.team.groupId, req.attendanceId);
  if (!entry) return { ok: false, failure: { ok: false, kind: 'not-found', error: WRITE_NOT_FOUND } };
  const gate = serviceGate(await loadTeamStructure(ctx.team, ctx.notices), ctx.today, entry, true);
  if (!gate.ok) return { ok: false, failure: gate.failure };
  if (acceptedIsNoop && entry.status === 'confirmed') return { ok: true, entry, personId: null, noop: true };
  if (entry.status !== 'needs-response') return { ok: false, failure: stale(entry.status) };
  if (entry.personId === null) return { ok: false, failure: { ok: false, kind: 'not-found', error: WRITE_NOT_FOUND } };

  const aliasIds = await readAliasIds(entry.personId);
  const availability = await checkAvailability(
    ctx.team,
    aliasIds,
    { scheduleId: entry.scheduleId, date: entry.date, ...gate.clock, timeZone: ctx.team.timeZone },
    new Set([entry.attendanceId]),
  );
  const unavailable = availabilityFailure(availability, req.overrideConflicts);
  if (unavailable) return { ok: false, failure: unavailable };
  return { ok: true, entry, personId: entry.personId };
}

/** Sends `write`, then reads the attendance back. `applied` decides success from what Rock holds. */
async function writeAndReadBack(
  ctx: WriteContext,
  label: string,
  attendanceId: number,
  write: () => Promise<unknown>,
): Promise<{ after: Awaited<ReturnType<typeof readAttendance>>; writeFailed: boolean } | LeaderWriteFailure> {
  ctx.touched();
  let writeFailed = false;
  try {
    await write();
  } catch (error) {
    if (error instanceof LeaderRockRefused) return refusalFailure(error);
    writeFailed = true;
    console.error(`[v3-roster-leader] ${label} write failed`, error instanceof Error ? error.message.slice(0, 120) : error);
  }
  try {
    return { after: await readAttendance(attendanceId), writeFailed };
  } catch (error) {
    if (error instanceof LeaderRockRefused) return refusalFailure(error);
    console.error(`[v3-roster-leader] ${label} read-back failed`, error instanceof Error ? error.message.slice(0, 120) : error);
    return { ok: false, kind: 'unconfirmed', error: WRITE_UNCONFIRMED };
  }
}

const isFailure = (value: object): value is LeaderWriteFailure => 'ok' in value;

/**
 * Marks a pending entry accepted on the person's behalf, through the same
 * Rock call their own Accept uses. An entry already accepted is a success that
 * writes nothing. A declined or removed entry is stale.
 */
export async function runMarkAccepted(ctx: WriteContext, req: MarkAcceptedRequest): Promise<LeaderWriteResult<MarkAcceptedResult>> {
  const prepared = await prepare(ctx, req, true);
  if (!prepared.ok) return prepared.failure;
  if ('noop' in prepared) {
    return { ok: true, replayed: false, data: { action: 'mark-accepted', attendanceId: prepared.entry.attendanceId, status: 'confirmed', noop: true } };
  }
  const sent = await writeAndReadBack(ctx, 'mark-accepted', prepared.entry.attendanceId, () => confirmAttendance(prepared.entry.attendanceId));
  if (isFailure(sent)) return sent;
  if (sent.after?.status === 'confirmed') {
    return { ok: true, replayed: false, data: { action: 'mark-accepted', attendanceId: prepared.entry.attendanceId, status: 'confirmed', noop: false } };
  }
  return sent.writeFailed ? { ok: false, kind: 'write-failed', error: WRITE_FAILED } : { ok: false, kind: 'unconfirmed', error: WRITE_UNCONFIRMED };
}

/**
 * Asks a pending person again, through the same pending path an assignment
 * uses: Rock reuses their row and sends its confirmation request. Only an
 * entry still waiting on the person can be asked again.
 */
export async function runResend(ctx: WriteContext, req: ResendRequest): Promise<LeaderWriteResult<ResendResult>> {
  const prepared = await prepare(ctx, req, false);
  if (!prepared.ok) return prepared.failure;
  if (prepared.personId === null) return { ok: false, kind: 'not-found', error: WRITE_NOT_FOUND };
  const { entry, personId } = prepared;
  const sent = await writeAndReadBack(ctx, 'resend', entry.attendanceId, () => addPending(personId, entry.occurrenceId));
  if (isFailure(sent)) return sent;
  // The entry was pending before the request, so an unchanged read-back cannot show the request landed: only a write Rock rejected shows.
  if (sent.after?.status === 'needs-response' && !sent.writeFailed) {
    return { ok: true, replayed: false, data: { action: 'resend', attendanceId: entry.attendanceId, status: 'needs-response' } };
  }
  if (sent.after && sent.after.status !== 'needs-response') return stale(sent.after.status);
  return sent.writeFailed ? { ok: false, kind: 'write-failed', error: WRITE_FAILED } : { ok: false, kind: 'unconfirmed', error: WRITE_UNCONFIRMED };
}
