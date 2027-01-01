import 'server-only';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { ledGroupIds, leaderRoleIds, SERVING_TEAM_GROUP_TYPE_ID } from '@/lib/v3/roster/leader/leaderRules';
import type { LeaderRefusal, LeaderScope, LeaderTeam, LookupNotice } from '@/lib/v3/roster/leader/leaderTypes';
import { peopleSearchScope } from '@/lib/peopleSearchScope';
import { ALL_CAMPUSES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { campusTimeZone } from '@/lib/v3/roster/rosterModel';
import { NO_PERSON, SIGNED_OUT } from '@/v3/roster/responseMessages';
import { groupIsActive, readAll, readByIds, readSoft, refusalStatus, refusedFailure, rockRead } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { resolveGroupCampuses } from '@/server-actions/v3/roster/leader/scope/groupCampus';

export type LeaderIdentity =
  | { ok: true; personId: number; editsEveryCampus: boolean }
  | { ok: false; kind: 'signed-out' | 'no-person' | 'read-failed'; error: string }
  | LeaderRefusal;

/** The call named when Rock refuses the key while the session resolves the person's access. */
export const SESSION_CALL = 'GET (Rock access resolution)';

export const LEADER_READ_FAILED = 'Could not read your teams from Rock. Try again.';

/**
 * The signed-in person, by their resolved Rock identity only. Household ids in
 * `personIds` never widen whose teams are read, and nothing on the session's
 * runsheet access (edit roles, campuses) is consulted: leadership is Rock
 * group membership and nothing else. `editsEveryCampus` marks a Global editor;
 * it never makes anyone a leader and only sets how far a guest search reaches.
 */
export async function signedInLeaderCandidate(): Promise<LeaderIdentity> {
  let session: Awaited<ReturnType<typeof getRockSession>>;
  try {
    session = await getRockSession();
  } catch (error) {
    if (error instanceof Error && error.message === 'FORBIDDEN') return { ok: false, kind: 'signed-out', error: SIGNED_OUT };
    console.error('[v3-leader-roster] session lookup failed', error instanceof Error ? error.message : error);
    // The access resolver reads Rock with the same key, so its refusal is a refusal here too.
    const status = refusalStatus(error);
    if (status !== null) return refusedFailure(SESSION_CALL, status);
    return { ok: false, kind: 'read-failed', error: LEADER_READ_FAILED };
  }
  const personId = Number(session?.contact?.id);
  if (!Number.isInteger(personId) || personId <= 0) return { ok: false, kind: 'no-person', error: NO_PERSON };
  return { ok: true, personId, editsEveryCampus: peopleSearchScope(session) === ALL_CAMPUSES };
}

/**
 * The teams a person leads: active membership of a GroupType 23 team in a role
 * Rock marks as leader (Captain never counts). The lookups follow the access
 * resolver: the leader-role lookup falls back to the known role ids when Rock
 * cannot answer, and says so. Memberships and groups are read fresh and fail
 * closed: a refusal throws LeaderRockRefused.
 */
export async function resolveLeaderScope(personId: number): Promise<LeaderScope> {
  const degraded: LookupNotice[] = [];
  const [roles, memberships] = await Promise.all([
    readSoft(
      '/GroupTypeRoles',
      degraded,
      () => rockRead('/GroupTypeRoles', { $filter: `GroupTypeId eq ${SERVING_TEAM_GROUP_TYPE_ID}`, $select: 'Id,IsLeader', $top: 100 }),
      null as any[] | null,
    ),
    readAll(
      '/GroupMembers',
      { filter: `PersonId eq ${personId} and GroupMemberStatus eq '1' and IsArchived eq false`, select: 'Id,GroupId,GroupRoleId,GroupTypeId' },
      true,
    ),
  ]);
  const { roleIds, usedFallback } = leaderRoleIds(Array.isArray(roles) ? roles : null);
  const groupIds = ledGroupIds(memberships, roleIds);

  const rows = await readByIds('/Groups', groupIds, 'Id,Name,GroupTypeId,CampusId,ParentGroupId,IsActive', { noCache: true });
  // Re-checked in memory so a malformed reply can never widen the set.
  const groups = new Map<number, any>(
    rows
      .filter((g) => groupIds.includes(Number(g.Id)) && Number(g.GroupTypeId) === SERVING_TEAM_GROUP_TYPE_ID && groupIsActive(g))
      .map((g) => [Number(g.Id), g]),
  );
  const campuses = await resolveGroupCampuses([...groups.values()]);

  const teams: LeaderTeam[] = [...groups.values()]
    .map((g) => {
      const campus = campuses.get(Number(g.Id)) ?? null;
      return { groupId: Number(g.Id), name: String(g.Name || '').trim(), campus, timeZone: campusTimeZone(campus) };
    })
    .sort((a, b) => (a.campus ?? '').localeCompare(b.campus ?? '') || a.name.localeCompare(b.name) || a.groupId - b.groupId);

  return {
    personId,
    isLeader: teams.length > 0,
    teams,
    campuses: [...new Set(teams.map((t) => t.campus).filter((c): c is RunsheetCampusCode => c !== null))],
    usedLeaderRoleFallback: usedFallback,
    degraded,
  };
}

/** The led team with this id, or null. A team the person does not lead and a team that does not exist look the same. */
export function findLedTeam(scope: LeaderScope, groupId: number): LeaderTeam | null {
  return scope.teams.find((t) => t.groupId === groupId) ?? null;
}
