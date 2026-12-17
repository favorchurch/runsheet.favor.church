/**
 * Leader roster (Runsheet V3): the requests and answers of the five leader
 * mutations. Every write answers with a LeaderWriteResult. A refusal names the
 * Rock call (METHOD and path), so a refused write can never look like a failed
 * or an applied one. Nothing here carries contact data.
 */
import type { LeaderRefusal, PickerConflict } from '@/lib/v3/roster/leader/leaderTypes';
import type { AssignmentStatus } from '@/lib/v3/roster/rosterModel';

export type LeaderWriteAction = 'assign' | 'remove' | 'move' | 'resend' | 'mark-accepted';

/**
 * Every request carries a client request id, minted once per user action. A
 * repeat of the same request (a double tap, a retry after a lost response)
 * carries the same id and is answered from the first result, never written twice.
 */
interface WriteRequest {
  clientRequestId: string;
  groupId: number;
}

/** Same-time conflicts refuse a write unless the request carries this explicit override. */
interface Overridable {
  overrideConflicts?: boolean;
}

/** Put a person into a position at a service. Occupied cells append. */
export interface AssignRequest extends WriteRequest, Overridable {
  locationId: number;
  scheduleId: number;
  /** Campus-local `YYYY-MM-DD`. */
  date: string;
  personId: number;
}

export interface RemoveRequest extends WriteRequest {
  attendanceId: number;
}

/** Move an assignment to another position or service on the same date. */
export interface MoveRequest extends WriteRequest, Overridable {
  attendanceId: number;
  /** The assignment's own date. A different date is refused, never moved. */
  date: string;
  toLocationId: number;
  toScheduleId: number;
}

export interface ResendRequest extends WriteRequest, Overridable {
  attendanceId: number;
}

export interface MarkAcceptedRequest extends WriteRequest, Overridable {
  attendanceId: number;
}

/** Rock sent its confirmation request. A result without it is a 'confirmation-not-sent' failure, never this. */
type ConfirmationSent = { confirmation: 'sent' };

export interface AssignResult extends ConfirmationSent {
  action: 'assign';
  attendanceId: number;
  personId: number;
  /** Always pending: Rock asks the person to confirm. */
  status: 'needs-response';
}

export interface RemoveResult {
  action: 'remove';
  attendanceId: number;
}

export interface MoveResult extends ConfirmationSent {
  action: 'move';
  fromAttendanceId: number;
  /** The new assignment. It is pending, and Rock asks the person to confirm again. */
  attendanceId: number;
  status: 'needs-response';
}

export interface ResendResult extends ConfirmationSent {
  action: 'resend';
  attendanceId: number;
  status: 'needs-response';
}

export interface MarkAcceptedResult {
  action: 'mark-accepted';
  attendanceId: number;
  status: 'confirmed';
  /** The entry was already accepted, so nothing was written. */
  noop: boolean;
}

export type LeaderWriteData = AssignResult | RemoveResult | MoveResult | ResendResult | MarkAcceptedResult;

/**
 * What a move did, from Rock read-back. `null` means Rock could not be read, so
 * that half is unknown. `originalRemoved` is false whenever the add did not apply.
 */
export interface MoveProgress {
  added: boolean | null;
  originalRemoved: boolean | null;
  /** The new assignment, when Rock holds one. */
  addedAttendanceId: number | null;
}

/** What was written before the confirmation request failed to go out. */
export type SavedWrite = Omit<AssignResult, 'confirmation'> | Omit<MoveResult, 'confirmation'> | Omit<ResendResult, 'confirmation'>;

interface Failure {
  ok: false;
  error: string;
}

export type LeaderWriteFailure =
  | (Failure & { kind: 'signed-out' | 'no-person' | 'not-found' | 'invalid' | 'read-failed' | 'past' | 'not-running' })
  | (LeaderRefusal & { move?: MoveProgress })
  | (Failure & { kind: 'blackout'; reason: string })
  | (Failure & { kind: 'conflict'; conflicts: PickerConflict[] })
  /** The person already holds the position at this service. */
  | (Failure & { kind: 'duplicate'; attendanceId: number; status: AssignmentStatus })
  /** The entry is not in the state the action needs. `status` is what Rock holds now (null: removed). */
  | (Failure & { kind: 'stale'; status: AssignmentStatus | null })
  /** Rock did not apply the write. */
  | (Failure & { kind: 'write-failed'; move?: MoveProgress })
  /** The write may have applied: Rock could not be read back, or the read-back is not what was asked for. */
  | (Failure & { kind: 'unconfirmed'; move?: MoveProgress })
  /**
   * The change applied, but Rock's confirmation request did not go out: 'refused'
   * (401 or 403 on `call`) or 'failed' (Rock did not take it, so the person was
   * not asked). It is never a success. `saved` is what was written (for a resend,
   * nothing). Ask again with Resend.
   */
  | (Failure & { kind: 'confirmation-not-sent'; reason: 'refused' | 'failed'; call: string; status?: number; saved: SavedWrite })
  /** A move added the new assignment but did not remove the original. */
  | (Failure & { kind: 'partial'; move: MoveProgress });

export type LeaderWriteResult<T extends LeaderWriteData> =
  | { ok: true; data: T; /** Answered from the first result of this client request id. Nothing was written again. */ replayed: boolean }
  | LeaderWriteFailure;
