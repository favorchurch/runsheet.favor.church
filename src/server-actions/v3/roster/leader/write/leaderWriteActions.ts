'use server';

import { z } from 'zod';
import { timed } from '@/lib/perfTiming';
import { isRealIsoDate } from '@/lib/v3/roster/leader/leaderRules';
import { WRITE_INVALID } from '@/lib/v3/roster/leader/write/writeMessages';
import { CLIENT_REQUEST_ID, requestFingerprint } from '@/lib/v3/roster/leader/write/writeRules';
import type {
  AssignResult,
  LeaderWriteResult,
  MarkAcceptedResult,
  MoveResult,
  RemoveResult,
  ResendResult,
} from '@/lib/v3/roster/leader/write/writeTypes';
import { runAssign } from '@/server-actions/v3/roster/leader/write/assign';
import { runMarkAccepted, runResend } from '@/server-actions/v3/roster/leader/write/confirmations';
import { runMove } from '@/server-actions/v3/roster/leader/write/move';
import { runRemove } from '@/server-actions/v3/roster/leader/write/remove';
import { runLeaderWrite } from '@/server-actions/v3/roster/leader/write/writeRunner';

const id = z.number().int().positive();
const clientRequestId = z.string().regex(CLIENT_REQUEST_ID);
const date = z.string().refine(isRealIsoDate);
const override = z.boolean().optional();

const assignSchema = z
  .object({ clientRequestId, groupId: id, locationId: id, scheduleId: id, date, personId: id, overrideConflicts: override })
  .strict();
const removeSchema = z.object({ clientRequestId, groupId: id, attendanceId: id }).strict();
const moveSchema = z
  .object({ clientRequestId, groupId: id, attendanceId: id, date, toLocationId: id, toScheduleId: id, overrideConflicts: override })
  .strict();
const confirmSchema = z.object({ clientRequestId, groupId: id, attendanceId: id, overrideConflicts: override }).strict();

const invalid = { ok: false, kind: 'invalid', error: WRITE_INVALID } as const;

/**
 * Puts a person into a position at a service as a pending request: Rock's own
 * confirmation goes to them. Occupied cells append. The leader's authority over
 * the team and the person's availability are re-read from Rock just before the write.
 */
export async function assignLeaderPerson(input: {
  clientRequestId: string;
  groupId: number;
  locationId: number;
  scheduleId: number;
  date: string;
  personId: number;
  overrideConflicts?: boolean;
}): Promise<LeaderWriteResult<AssignResult>> {
  const parsed = assignSchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { clientRequestId: requestId, ...req } = parsed.data;
  return timed('leader-assign', () =>
    runLeaderWrite({
      action: 'assign',
      groupId: req.groupId,
      clientRequestId: requestId,
      fingerprint: requestFingerprint({ ...req, overrideConflicts: req.overrideConflicts === true }),
      run: (ctx) => runAssign(ctx, { ...req, clientRequestId: requestId }),
    }),
  );
}

/** Unschedules one entry of a team the signed-in person leads. A declined entry stays until a leader removes it. */
export async function removeLeaderAssignment(input: {
  clientRequestId: string;
  groupId: number;
  attendanceId: number;
}): Promise<LeaderWriteResult<RemoveResult>> {
  const parsed = removeSchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { clientRequestId: requestId, ...req } = parsed.data;
  return timed('leader-remove', () =>
    runLeaderWrite({
      action: 'remove',
      groupId: req.groupId,
      clientRequestId: requestId,
      fingerprint: requestFingerprint(req),
      run: (ctx) => runRemove(ctx, { ...req, clientRequestId: requestId }),
    }),
  );
}

/**
 * Moves an entry to another position or service on its own date. The new
 * assignment is added (pending) before the original is removed.
 */
export async function moveLeaderAssignment(input: {
  clientRequestId: string;
  groupId: number;
  attendanceId: number;
  date: string;
  toLocationId: number;
  toScheduleId: number;
  overrideConflicts?: boolean;
}): Promise<LeaderWriteResult<MoveResult>> {
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { clientRequestId: requestId, ...req } = parsed.data;
  return timed('leader-move', () =>
    runLeaderWrite({
      action: 'move',
      groupId: req.groupId,
      clientRequestId: requestId,
      fingerprint: requestFingerprint({ ...req, overrideConflicts: req.overrideConflicts === true }),
      run: (ctx) => runMove(ctx, { ...req, clientRequestId: requestId }),
    }),
  );
}

/** Asks a pending person to confirm again. */
export async function resendLeaderConfirmation(input: {
  clientRequestId: string;
  groupId: number;
  attendanceId: number;
  overrideConflicts?: boolean;
}): Promise<LeaderWriteResult<ResendResult>> {
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { clientRequestId: requestId, ...req } = parsed.data;
  return timed('leader-resend', () =>
    runLeaderWrite({
      action: 'resend',
      groupId: req.groupId,
      clientRequestId: requestId,
      fingerprint: requestFingerprint({ ...req, overrideConflicts: req.overrideConflicts === true }),
      run: (ctx) => runResend(ctx, { ...req, clientRequestId: requestId }),
    }),
  );
}

/** Marks a pending entry accepted on the person's behalf. An entry already accepted is a no-op success. */
export async function markLeaderAssignmentAccepted(input: {
  clientRequestId: string;
  groupId: number;
  attendanceId: number;
  overrideConflicts?: boolean;
}): Promise<LeaderWriteResult<MarkAcceptedResult>> {
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) return invalid;
  const { clientRequestId: requestId, ...req } = parsed.data;
  return timed('leader-mark-accepted', () =>
    runLeaderWrite({
      action: 'mark-accepted',
      groupId: req.groupId,
      clientRequestId: requestId,
      fingerprint: requestFingerprint({ ...req, overrideConflicts: req.overrideConflicts === true }),
      run: (ctx) => runMarkAccepted(ctx, { ...req, clientRequestId: requestId }),
    }),
  );
}
