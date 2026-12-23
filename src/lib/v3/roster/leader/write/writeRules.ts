/**
 * The pure rules behind the leader mutations: request ids, request
 * fingerprints, where a person stands in a cell, and what a move did.
 */
import { dedupeOccupants } from '@/lib/v3/roster/leader/leaderRules';
import type { MoveProgress } from '@/lib/v3/roster/leader/write/writeTypes';
import type { AssignmentStatus } from '@/lib/v3/roster/rosterModel';

/** A client request id: 8 to 100 URL-safe characters, as a UUID or a timestamped token is. */
export const CLIENT_REQUEST_ID = /^[A-Za-z0-9_.:-]{8,100}$/;

/** The most changes one request from a leaving page may carry. */
export const LEAVING_SEND_MAX = 50;

/**
 * The part of a request that decides what it does, as stable text. The client
 * request id is left out: it names the attempt, and the fingerprint tells a
 * repeat of the same change from a different change that reuses the id.
 */
export function requestFingerprint(fields: Record<string, string | number | boolean | undefined>): string {
  return JSON.stringify(
    Object.keys(fields)
      .sort()
      .map((key) => [key, fields[key] ?? null]),
  );
}

/** A service date before the campus's today is past. Today itself is still open. */
export function isPastDate(date: string, today: string): boolean {
  return date < today;
}

export interface AttendanceLite {
  attendanceId: number;
  occurrenceId: number;
  aliasId: number;
  /** Null when the row is no longer an assignment (Rock keeps the row after a removal). */
  status: AssignmentStatus | null;
}

export interface Standing {
  attendanceId: number;
  status: AssignmentStatus;
}

/**
 * Where a person stands among a cell's attendances, over all their aliases:
 * a live row beats a declined one, then the newest row. Removed rows do not
 * count. Null when they hold no assignment there.
 */
export function standingOf(rows: readonly AttendanceLite[], aliasIds: ReadonlySet<number>): Standing | null {
  const mine = rows
    .filter((row) => aliasIds.has(row.aliasId) && row.status !== null)
    .map((row) => ({ attendanceId: row.attendanceId, personId: 1, name: '', status: row.status as AssignmentStatus, declineReasonId: null }));
  const best = dedupeOccupants(mine)[0];
  return best ? { attendanceId: best.attendanceId, status: best.status } : null;
}

/** An assignment that is asked of a person and not declined or removed. */
export const isLive = (status: AssignmentStatus | null): status is 'needs-response' | 'confirmed' =>
  status === 'needs-response' || status === 'confirmed';

/** The move's two halves, from the read-back of each. `undefined` is a read that failed. */
export function moveProgress(
  added: Standing | null | undefined,
  original: AttendanceLite | null | undefined,
): MoveProgress {
  return {
    added: added === undefined ? null : added !== null && isLive(added.status),
    originalRemoved: original === undefined ? null : original === null || original.status === null,
    addedAttendanceId: added ? added.attendanceId : null,
  };
}
