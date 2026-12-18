import 'server-only';

import { revalidatePath } from 'next/cache';
import type { LeaderTeam, LookupNotice } from '@/lib/v3/roster/leader/leaderTypes';
import { WRITE_NOT_FOUND, WRITE_READ_FAILED } from '@/lib/v3/roster/leader/write/writeMessages';
import type { LeaderWriteAction, LeaderWriteData, LeaderWriteFailure, LeaderWriteResult, MoveProgress } from '@/lib/v3/roster/leader/write/writeTypes';
import { campusToday } from '@/lib/v3/roster/rosterModel';
import { LeaderRockRefused, refusedFailure } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { findLedTeam, resolveLeaderScope, signedInLeaderCandidate } from '@/server-actions/v3/roster/leader/scope/leaderScope';
import { runOnce } from '@/server-actions/v3/roster/leader/write/idempotency';

export interface WriteContext {
  team: LeaderTeam;
  /** Campus-local today, from the team's campus. */
  today: string;
  notices: LookupNotice[];
  /** Call once a write is about to be sent: cached roster pages refresh whether or not Rock accepts it. */
  touched(): void;
}

/**
 * A Rock refusal (401 or 403) as a refusal naming the call. The server log
 * carries the exact endpoint as `[v3-roster-leader] refused <METHOD> <path>`.
 * The refusal is the answer: no other path is tried.
 */
export function refusalFailure(error: LeaderRockRefused, move?: MoveProgress): LeaderWriteFailure {
  console.error(`[v3-roster-leader] refused ${error.call}`);
  return { ...refusedFailure(error.call, error.status), ...(move ? { move } : {}) };
}

/**
 * The frame every mutation runs in. It resolves the signed-in person and
 * re-resolves, from Rock, whether they lead `groupId`: a team that is not led
 * and a team that does not exist get the same answer, and nothing about either
 * is read. Only then does the action run, once per client request id.
 */
export async function runLeaderWrite<T extends LeaderWriteData>(input: {
  action: LeaderWriteAction;
  groupId: number;
  clientRequestId: string;
  fingerprint: string;
  run: (ctx: WriteContext) => Promise<LeaderWriteResult<T>>;
}): Promise<LeaderWriteResult<T>> {
  const who = await signedInLeaderCandidate();
  if (!who.ok) {
    if (who.kind === 'refused') console.error(`[v3-roster-leader] refused ${who.call}`);
    return who;
  }
  try {
    const scope = await resolveLeaderScope(who.personId);
    const team = findLedTeam(scope, input.groupId);
    if (!team) return { ok: false, kind: 'not-found', error: WRITE_NOT_FOUND };
    return await runOnce(who.personId, input.action, input.clientRequestId, input.fingerprint, () =>
      input.run({
        team,
        today: campusToday(team.campus),
        notices: [...scope.degraded],
        touched: () => revalidatePath('/roster'),
      }),
    );
  } catch (error) {
    if (error instanceof LeaderRockRefused) return refusalFailure(error);
    console.error(`[v3-roster-leader] ${input.action} failed`, error instanceof Error ? error.message.slice(0, 120) : error);
    return { ok: false, kind: 'read-failed', error: WRITE_READ_FAILED };
  }
}
