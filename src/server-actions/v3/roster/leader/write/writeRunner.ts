import 'server-only';

import { assertCallerMayWrite, CallerRefused } from '@/auth0-hooks/server/callerSession';
import { WriteLockBusyError } from '@/server-actions/internal/writeLock';
import type { LeaderTeam, LookupNotice } from '@/lib/v3/roster/leader/leaderTypes';
import { WRITE_NOT_FOUND, WRITE_READ_FAILED } from '@/lib/v3/roster/leader/write/writeMessages';
import type { LeaderWriteAction, LeaderWriteData, LeaderWriteFailure, LeaderWriteResult, MoveProgress } from '@/lib/v3/roster/leader/write/writeTypes';
import { campusToday } from '@/lib/v3/roster/rosterModel';
import { LeaderRockRefused, refusedFailure } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { findLedTeam, resolveLeaderScope, signedInLeaderCandidate } from '@/server-actions/v3/roster/leader/scope/leaderScope';
import { runOnce } from '@/server-actions/v3/roster/leader/write/idempotency';
import { withoutPageRender } from '@/server-actions/v3/roster/leader/write/withoutPageRender';

export interface WriteContext {
  team: LeaderTeam;
  /** Campus-local today, from the team's campus. */
  today: string;
  notices: LookupNotice[];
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
 * The answer carries no page render: see withoutPageRender.
 */
export async function runLeaderWrite<T extends LeaderWriteData>(input: LeaderWrite<T>): Promise<LeaderWriteResult<T>> {
  return withoutPageRender(() => writeAsLeader(input));
}

interface LeaderWrite<T extends LeaderWriteData> {
  action: LeaderWriteAction;
  groupId: number;
  clientRequestId: string;
  fingerprint: string;
  run: (ctx: WriteContext) => Promise<LeaderWriteResult<T>>;
}

async function writeAsLeader<T extends LeaderWriteData>(input: LeaderWrite<T>): Promise<LeaderWriteResult<T>> {
  const who = await signedInLeaderCandidate();
  if (!who.ok) {
    if (who.kind === 'refused') console.error(`[v3-roster-leader] refused ${who.call}`);
    return who;
  }
  try {
    const scope = await resolveLeaderScope(who.personId);
    const team = findLedTeam(scope, input.groupId);
    if (!team) return { ok: false, kind: 'not-found', error: WRITE_NOT_FOUND };
    // Asked before the action too: its read-back could otherwise report a colleague's same change as this one's.
    assertCallerMayWrite({ method: 'PUT', path: '/Attendances' });
    return await runOnce(who.personId, input.action, input.clientRequestId, input.fingerprint, () =>
      input.run({
        team,
        today: campusToday(team.campus),
        notices: [...scope.degraded],
      }),
    );
  } catch (error) {
    if (error instanceof LeaderRockRefused) return refusalFailure(error);
    if (error instanceof CallerRefused || error instanceof WriteLockBusyError) {
      return { ok: false, kind: 'write-failed', error: error.message };
    }
    console.error(`[v3-roster-leader] ${input.action} failed`, error instanceof Error ? error.message.slice(0, 120) : error);
    return { ok: false, kind: 'read-failed', error: WRITE_READ_FAILED };
  }
}
