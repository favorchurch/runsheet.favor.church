'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { assertCallerMaySend, assertCallerMayWrite, CallerRefused } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { RUNSHEET_CAMPUS_CODES } from '@/lib/runsheetCampus';
import { timed } from '@/lib/perfTiming';
import {
  addIsoDays,
  alreadyAnswered,
  assignmentStatus,
  campusToday,
  canRespond,
  declineReasonError,
  expectedStatus,
  rangeError,
  type MyAssignmentsResult,
  type RespondToAssignmentResult,
  type RosterCountsResult,
} from '@/lib/v3/roster/rosterModel';
import { RockHttpError, rockPut } from '@/server-actions/internal/rockFetch';
import {
  CHANGED_MESSAGE, PAST_SERVICE_MESSAGE, SIGNED_OUT, NO_PERSON, READ_FAILED, NOT_FOUND,
  INVALID_RESPONSE, WRITE_FAILED_READ_FAILED, READ_BACK_FAILED, WRITE_FAILED, WRITE_UNCONFIRMED,
} from '@/v3/roster/responseMessages';
import {
  attachRunsheets,
  fetchAliasIds,
  fetchAttendanceRow,
  fetchAttendanceRows,
  hydrateAssignments,
  loadRunsheetIndex,
  sortAssignments,
  type AttendanceRow,
} from '@/server-actions/v3/roster/rockMyRoster';

const COUNTS_WINDOW_DAYS = 180;

type Identity =
  | { ok: true; session: Awaited<ReturnType<typeof getRockSession>>; personId: number }
  | { ok: false; error: string };

/**
 * The signed-in person, by their resolved Rock identity only. Household ids
 * in `personIds` never widen whose roster is read or answered.
 */
async function signedInPerson(): Promise<Identity> {
  let session: Awaited<ReturnType<typeof getRockSession>>;
  try {
    session = await getRockSession();
  } catch (error) {
    if (error instanceof Error && error.message === 'FORBIDDEN') return { ok: false, error: SIGNED_OUT };
    console.error('[v3-roster] session lookup failed', error instanceof Error ? error.message : error);
    return { ok: false, error: READ_FAILED };
  }
  const personId = Number(session?.contact?.id);
  if (!Number.isInteger(personId) || personId <= 0) return { ok: false, error: NO_PERSON };
  return { ok: true, session, personId };
}

const rangeSchema = z.object({ from: z.string(), to: z.string() }).strict();

/**
 * The signed-in person's Group Scheduler assignments, across every team they
 * are scheduled on, whose service date falls in `[from, to]` (campus-local).
 */
export async function getMyAssignments(input: { from: string; to: string }): Promise<MyAssignmentsResult> {
  return timed('my-assignments', () => loadMyAssignments(input));
}

async function loadMyAssignments(input: { from: string; to: string }): Promise<MyAssignmentsResult> {
  const parsed = rangeSchema.safeParse(input);
  const invalid = parsed.success ? rangeError(parsed.data.from, parsed.data.to) : 'Dates must be YYYY-MM-DD.';
  if (!parsed.success || invalid) return { success: false, assignments: [], error: invalid ?? undefined };
  const { from, to } = parsed.data;

  const who = await signedInPerson();
  if (!who.ok) return { success: false, assignments: [], error: who.error };

  try {
    // The runsheet lookup needs only the session, so it loads alongside the alias ids.
    const index = loadRunsheetIndex(who.session);
    // A failed lookup matters only when there is an assignment to link; until then it is not awaited.
    index.catch(() => undefined);
    const aliasIds = await fetchAliasIds(who.personId);
    const rows = await fetchAttendanceRows(aliasIds, from, to);
    const hydrated = await hydrateAssignments(rows, { from, to });
    const assignments = hydrated.length > 0 ? attachRunsheets(hydrated, await index) : [];
    return { success: true, assignments: sortAssignments(assignments) };
  } catch (error) {
    console.error('[v3-roster] assignments read failed', error instanceof Error ? error.message : error);
    return { success: false, assignments: [], error: READ_FAILED };
  }
}

/** Counts for the Roster badge: upcoming assignments, by each campus's own today. */
export async function getRosterCounts(): Promise<RosterCountsResult> {
  const empty = { needsResponse: 0, upcoming: 0 };
  const who = await signedInPerson();
  if (!who.ok) return { success: false, counts: empty, error: who.error };

  try {
    const now = new Date();
    const from = RUNSHEET_CAMPUS_CODES.map((campus) => campusToday(campus, now)).sort()[0];
    const to = addIsoDays(from, COUNTS_WINDOW_DAYS);
    const aliasIds = await fetchAliasIds(who.personId);
    const hydrated = await hydrateAssignments(await fetchAttendanceRows(aliasIds, from, to), { from, to }, now);
    const upcoming = hydrated
      .map((h) => h.assignment)
      .filter((a) => a.date >= campusToday(a.campus, now) && a.status !== 'declined');
    return {
      success: true,
      counts: {
        needsResponse: upcoming.filter((a) => a.status === 'needs-response').length,
        upcoming: upcoming.length,
      },
    };
  } catch (error) {
    console.error('[v3-roster] counts read failed', error instanceof Error ? error.message : error);
    return { success: false, counts: empty, error: READ_FAILED };
  }
}

const respondSchema = z
  .object({
    attendanceId: z.number().int().positive(),
    response: z.enum(['accept', 'decline', 'cancel']),
    reasonValueId: z.number().int().positive().nullable().optional(),
  })
  .strict();

function declineReasonOf(row: AttendanceRow | null | undefined): number | null {
  return row && assignmentStatus(row) === 'declined' && row.DeclineReasonValueId != null
    ? Number(row.DeclineReasonValueId)
    : null;
}

/**
 * Answers one of the signed-in person's own assignments through Rock's Group
 * Scheduler endpoints: accept (and "Accept instead") confirms, decline and
 * cancel ("I can no longer serve") decline. The status returned is always the
 * one read back from Rock afterwards.
 */
export async function respondToAssignment(input: {
  attendanceId: number;
  response: 'accept' | 'decline' | 'cancel';
  reasonValueId?: number | null;
}): Promise<RespondToAssignmentResult> {
  const parsed = respondSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, status: null, declineReasonId: null, error: INVALID_RESPONSE, failureKind: 'other' };
  }
  const { attendanceId, response } = parsed.data;
  const reasonValueId = parsed.data.reasonValueId ?? null;

  const who = await signedInPerson();
  if (!who.ok) return { success: false, status: null, declineReasonId: null, error: who.error, failureKind: who.error === READ_FAILED ? 'temporary' : 'other' };

  let before: { status: NonNullable<RespondToAssignmentResult['status']>; declineReasonId: number | null };
  try {
    const [aliasIds, row] = await Promise.all([fetchAliasIds(who.personId), fetchAttendanceRow(attendanceId)]);
    // Another person's attendance and a missing one get the same answer.
    if (!row || !aliasIds.includes(Number(row.PersonAliasId))) {
      return { success: false, status: null, declineReasonId: null, error: NOT_FOUND, failureKind: 'other' };
    }
    const [current] = await hydrateAssignments([row]);
    if (!current) return { success: false, status: null, declineReasonId: null, error: NOT_FOUND, failureKind: 'other' };
    const assignment = current.assignment;
    before = { status: assignment.status, declineReasonId: assignment.declineReasonId };
    const refuse = (error: string): RespondToAssignmentResult => ({ success: false, ...before, error, failureKind: 'other' });

    if (assignment.date < campusToday(assignment.campus)) {
      return refuse(PAST_SERVICE_MESSAGE);
    }
    if (
      alreadyAnswered({
        response,
        status: assignment.status,
        reasonValueId,
        currentReasonId: assignment.declineReasonId,
      })
    ) {
      return { success: true, ...before };
    }
    if (!canRespond(response, assignment.status)) {
      return refuse(CHANGED_MESSAGE);
    }
    const reasonError = declineReasonError({
      response,
      requiresReason: assignment.requiresDeclineReason,
      reasonValueId,
      options: assignment.declineReasons,
    });
    if (reasonError) return refuse(reasonError);
  } catch (error) {
    console.error('[v3-roster] respond pre-check failed', error instanceof Error ? error.message : error);
    return { success: false, status: null, declineReasonId: null, error: READ_FAILED, failureKind: 'temporary' };
  }

  try {
    assertCallerMayWrite({
      method: 'PUT',
      path: response === 'accept' ? '/Attendances/ScheduledPersonConfirm' : '/Attendances/ScheduledPersonDecline',
    });
    // Accepting is the caller's own assignment, proven above. Who Rock tells about a decline is not worked out yet,
    // so no list is given and a caller is always refused.
    if (response !== 'accept') assertCallerMaySend([]);
  } catch (error) {
    if (!(error instanceof CallerRefused)) throw error;
    return { success: false, ...before, error: error.message, failureKind: 'refused' };
  }

  let writeFailed = false;
  let refused = false;
  try {
    if (response === 'accept') {
      await rockPut('/Attendances/ScheduledPersonConfirm', { attendanceId });
    } else {
      await rockPut('/Attendances/ScheduledPersonDecline', {
        attendanceId,
        declineReasonValueId: reasonValueId ?? undefined,
      });
    }
  } catch (error) {
    writeFailed = true;
    refused = error instanceof RockHttpError && (error.status === 401 || error.status === 403);
    console.error('[v3-roster] Rock rejected the response', error instanceof Error ? error.message : error);
  }
  // A PUT that threw may still have been applied by Rock, so cached tabs refresh whether or not it succeeded.
  revalidatePath('/roster');

  // Rock is the source of truth: report what it now holds, never the request.
  let after: AttendanceRow | null | undefined;
  try {
    after = await fetchAttendanceRow(attendanceId);
  } catch (error) {
    console.error('[v3-roster] response read-back failed', error instanceof Error ? error.message : error);
  }
  if (after === undefined) {
    return {
      success: false,
      ...before,
      failureKind: refused ? 'refused' : 'temporary',
      error: writeFailed ? WRITE_FAILED_READ_FAILED : READ_BACK_FAILED,
    };
  }

  const status = after ? assignmentStatus(after) : null;
  const success = status === expectedStatus(response);
  return {
    success,
    status,
    declineReasonId: declineReasonOf(after),
    ...(success
      ? {}
      : {
          failureKind: refused ? 'refused' : 'temporary',
          error: writeFailed ? WRITE_FAILED : WRITE_UNCONFIRMED,
        }),
  };
}
