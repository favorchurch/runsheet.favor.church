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
  isoDatePart,
  rangeError,
  type MyAssignmentsResult,
  type RespondToAssignmentResult,
  needsResponseCount,
  type RosterCountResult,
} from '@/lib/v3/roster/rosterModel';
import { withSetUpLabels } from '@/lib/v3/roster/setUpTimes';
import { RockHttpError, rockGet, rockPut } from '@/server-actions/internal/rockFetch';
import { WriteLockBusyError, rosterLockKey, withWriteLock } from '@/server-actions/internal/writeLock';
import {
  CHANGED_MESSAGE, PAST_SERVICE_MESSAGE, SIGNED_OUT, NO_PERSON, READ_FAILED, NOT_FOUND,
  INVALID_RESPONSE, WRITE_FAILED_READ_FAILED, READ_BACK_FAILED, WRITE_FAILED, WRITE_UNCONFIRMED,
} from '@/v3/roster/responseMessages';
import { addMonths, monthOf, ROSTER_MONTHS } from '@/v3/roster/model';
import { dropRosterCount, keepRosterCount, openRosterCount } from '@/server-actions/v3/roster/rosterCountCache';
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
    const now = new Date();
    const counted = countWindow(now);
    // Asked before Rock is read, so an answer given meanwhile is never undone by this read's number.
    const slot = from <= counted.from && to >= counted.to ? openRosterCount(who.personId) : null;
    // The runsheet lookup needs only the session, so it loads alongside the alias ids.
    const index = loadRunsheetIndex(who.session);
    // A failed lookup matters only when there is an assignment to link; until then it is not awaited.
    index.catch(() => undefined);
    const aliasIds = await fetchAliasIds(who.personId);
    const rows = await fetchAttendanceRows(aliasIds, from, to);
    const hydrated = await hydrateAssignments(rows, { from, to });
    const assignments = hydrated.length > 0 ? attachRunsheets(hydrated, await index) : [];
    if (slot) {
      const kept = { count: needsResponseCount(assignments, now), readAt: now.toISOString() };
      // The page does not wait for the badge's cache.
      void slot.then(({ version }) => keepRosterCount(who.personId, version, kept)).catch(() => undefined);
    }
    return { success: true, assignments: withSetUpLabels(sortAssignments(assignments)) };
  } catch (error) {
    console.error('[v3-roster] assignments read failed', error instanceof Error ? error.message : error);
    return { success: false, assignments: [], error: READ_FAILED };
  }
}

/** The dates the Roster page reads, as seen from every campus: the badge and the page count the same assignments. */
function countWindow(now: Date): { from: string; to: string } {
  const from = RUNSHEET_CAMPUS_CODES.map((campus) => campusToday(campus, now)).sort()[0];
  return { from, to: addIsoDays(`${addMonths(monthOf(from), ROSTER_MONTHS + 1)}-01`, -1) };
}

/** Rock reads for the badge already under way on this instance, so two tabs opened together share one. */
const countReads = new Map<string, Promise<number>>();

async function readCount(personId: number, now: Date): Promise<number> {
  const { from, to } = countWindow(now);
  const rows = await fetchAttendanceRows(await fetchAliasIds(personId), from, to);
  // Most people have nothing to answer: then the attendances alone say so.
  const waiting = rows.filter((row) => assignmentStatus(row) === 'needs-response');
  const hydrated = await hydrateAssignments(waiting, { from, to }, now, { countOnly: true });
  return needsResponseCount(hydrated.map((h) => h.assignment), now);
}

/**
 * The number on the Roster badge for the signed-in person (issue 654). Home and Roster already read these
 * assignments and keep the number, so this reads Rock only when no page has within the cache's time.
 */
export async function getRosterCount(): Promise<RosterCountResult> {
  const who = await signedInPerson();
  if (!who.ok) return { success: false, error: who.error };
  const { personId } = who;

  try {
    const { version, kept } = await openRosterCount(personId);
    if (kept) return { success: true, personId, ...kept };
    const now = new Date();
    const key = `${personId}:${version}`;
    // Without a version a read from before an answer cannot be told apart, so it is not shared.
    let read = version === null ? undefined : countReads.get(key);
    if (!read) {
      read = timed('roster-count', () => readCount(personId, now)).finally(() => countReads.delete(key));
      if (version !== null) countReads.set(key, read);
    }
    const answer = { count: await read, readAt: now.toISOString() };
    await keepRosterCount(personId, version, answer);
    return { success: true, personId, ...answer };
  } catch (error) {
    console.error('[v3-roster] count read failed', error instanceof Error ? error.message : error);
    return { success: false, error: READ_FAILED };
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

async function readOccurrenceScope(occurrenceId: number): Promise<{ groupId: number; isoDate: string | null } | null> {
  if (!Number.isSafeInteger(occurrenceId) || occurrenceId <= 0) return null;
  const rows = (await rockGet(
    '/AttendanceOccurrences',
    { $filter: `Id eq ${occurrenceId}`, $select: 'Id,GroupId,OccurrenceDate', $top: 1 },
    true,
  )) as Array<{ Id: number; GroupId?: number | null; OccurrenceDate?: string | null }> | null;
  const row = rows?.[0];
  const groupId = Number(row?.GroupId);
  if (!row || Number(row.Id) !== occurrenceId || !Number.isInteger(groupId) || groupId <= 0) return null;
  return { groupId, isoDate: isoDatePart(row.OccurrenceDate) };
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

  const writePath = response === 'accept' ? '/Attendances/ScheduledPersonConfirm' : '/Attendances/ScheduledPersonDecline';

  let initialBefore: { status: NonNullable<RespondToAssignmentResult['status']>; declineReasonId: number | null };
  let lockGroupId: number;
  let lockDate: string;
  try {
    const [aliasIds, initialRow] = await Promise.all([fetchAliasIds(who.personId), fetchAttendanceRow(attendanceId)]);
    // Another person's attendance and a missing one get the same answer.
    if (!initialRow || !aliasIds.includes(Number(initialRow.PersonAliasId))) {
      return { success: false, status: null, declineReasonId: null, error: NOT_FOUND, failureKind: 'other' };
    }
    const initialStatus = assignmentStatus(initialRow);
    if (initialStatus === null) {
      return { success: false, status: null, declineReasonId: null, error: NOT_FOUND, failureKind: 'other' };
    }
    initialBefore = { status: initialStatus, declineReasonId: declineReasonOf(initialRow) };
    const initialOcc = await readOccurrenceScope(Number(initialRow.OccurrenceId));
    const initialDate = initialOcc?.isoDate ?? isoDatePart(initialRow.StartDateTime);
    if (!initialOcc || !initialDate) {
      return { success: false, status: null, declineReasonId: null, error: NOT_FOUND, failureKind: 'other' };
    }
    lockGroupId = initialOcc.groupId;
    lockDate = initialDate;
  } catch (error) {
    console.error('[v3-roster] respond pre-check failed', error instanceof Error ? error.message : error);
    return { success: false, status: null, declineReasonId: null, error: READ_FAILED, failureKind: 'temporary' };
  }

  // Refuse a read-lane caller (or an unsupported decline/cancel by a caller) before asking for any lock.
  try {
    assertCallerMayWrite({ method: 'PUT', path: writePath });
    // Accepting is the caller's own assignment, proven above. Who Rock tells about a decline is not worked out yet,
    // so no list is given and a caller is always refused.
    if (response !== 'accept') assertCallerMaySend([]);
  } catch (error) {
    if (!(error instanceof CallerRefused)) throw error;
    return { success: false, ...initialBefore, error: error.message, failureKind: 'refused' };
  }

  try {
    return await withWriteLock(rosterLockKey(lockGroupId, lockDate), async () => {
      let before: { status: NonNullable<RespondToAssignmentResult['status']>; declineReasonId: number | null };
      try {
        const [aliasIds, row] = await Promise.all([fetchAliasIds(who.personId), fetchAttendanceRow(attendanceId)]);
        // Another person's attendance and a missing one get the same answer.
        if (!row || !aliasIds.includes(Number(row.PersonAliasId))) {
          return { success: false, status: null, declineReasonId: null, error: NOT_FOUND, failureKind: 'other' };
        }
        const occ = await readOccurrenceScope(Number(row.OccurrenceId));
        const rowDate = occ?.isoDate ?? isoDatePart(row.StartDateTime);
        if (!occ || occ.groupId !== lockGroupId || rowDate !== lockDate) {
          return {
            success: false,
            status: assignmentStatus(row),
            declineReasonId: declineReasonOf(row),
            error: CHANGED_MESSAGE,
            failureKind: 'other',
          };
        }
        const [current] = await hydrateAssignments([row]);
        if (!current) return { success: false, status: null, declineReasonId: null, error: NOT_FOUND, failureKind: 'other' };
        const assignment = current.assignment;
        before = { status: assignment.status, declineReasonId: assignment.declineReasonId };
        const refuse = (error: string): RespondToAssignmentResult => ({ success: false, ...before, error, failureKind: 'other' });
        // The team and date of the assignment this decision is made from must match the ones the lock was taken for.
        if (current.groupId !== lockGroupId || assignment.date !== lockDate) return refuse(CHANGED_MESSAGE);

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
          // Answered somewhere else, so the number kept here may still count it.
          await dropRosterCount(who.personId);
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
        assertCallerMayWrite({ method: 'PUT', path: writePath });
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
      await dropRosterCount(who.personId);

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
    });
  } catch (error) {
    if (error instanceof WriteLockBusyError) {
      return { success: false, ...initialBefore, error: error.message, failureKind: 'temporary' };
    }
    throw error;
  }
}
