import 'server-only';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import {
  campusFromRockId,
  campusOfMinistryRoot,
  ledGroupIds,
  leaderRoleIds,
  SERVING_TEAM_GROUP_TYPE_ID,
} from '@/lib/v3/roster/leader/leaderRules';
import type { LeaderScope, LeaderTeam, LookupNotice } from '@/lib/v3/roster/leader/leaderTypes';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { campusTimeZone } from '@/lib/v3/roster/rosterModel';
import { NO_PERSON, SIGNED_OUT } from '@/v3/roster/responseMessages';
import { readAll, readByIds, readSoft, rockRead } from '@/server-actions/v3/roster/leader/read/leaderRockReads';

/** How far up a team's parent chain the campus is looked for when the team has no Rock campus. */
const MAX_ANCESTRY_DEPTH = 10;

export type LeaderIdentity =
  | { ok: true; personId: number }
  | { ok: false; kind: 'signed-out' | 'no-person' | 'read-failed'; error: string };

export const LEADER_READ_FAILED = 'Could not read your teams from Rock. Try again.';

/**
 * The signed-in person, by their resolved Rock identity only. Household ids in
 * `personIds` never widen whose teams are read, and nothing on the session's
 * runsheet access (edit roles, campuses) is consulted: leadership is Rock
 * group membership and nothing else.
 */
export async function signedInLeaderCandidate(): Promise<LeaderIdentity> {
  let session: Awaited<ReturnType<typeof getRockSession>>;
  try {
    session = await getRockSession();
  } catch (error) {
    if (error instanceof Error && error.message === 'FORBIDDEN') return { ok: false, kind: 'signed-out', error: SIGNED_OUT };
    console.error('[v3-leader-roster] session lookup failed', error instanceof Error ? error.message : error);
    return { ok: false, kind: 'read-failed', error: LEADER_READ_FAILED };
  }
  const personId = Number(session?.contact?.id);
  if (!Number.isInteger(personId) || personId <= 0) return { ok: false, kind: 'no-person', error: NO_PERSON };
  return { ok: true, personId };
}

/**
 * Campus of teams that carry no Rock campus: the campus ministry root above
 * them. Walks one parent level per read, so a deep chain costs one read a level.
 */
async function campusFromAncestry(groups: Map<number, any>): Promise<Map<number, RunsheetCampusCode>> {
  const found = new Map<number, RunsheetCampusCode>();
  // team id -> the ancestor currently being checked
  let frontier = new Map<number, number>();
  for (const [id, group] of groups) {
    if (group.ParentGroupId != null) frontier.set(id, Number(group.ParentGroupId));
  }
  const seen = new Map<number, number | null>();
  for (let depth = 0; depth < MAX_ANCESTRY_DEPTH && frontier.size > 0; depth++) {
    const unread = [...new Set(frontier.values())].filter((id) => !seen.has(id) && !campusOfMinistryRoot(id));
    for (const row of await readByIds('/Groups', unread, 'Id,ParentGroupId,CampusId')) {
      seen.set(Number(row.Id), row.ParentGroupId != null ? Number(row.ParentGroupId) : null);
    }
    const next = new Map<number, number>();
    for (const [teamId, ancestorId] of frontier) {
      const campus = campusOfMinistryRoot(ancestorId);
      if (campus) {
        found.set(teamId, campus);
        continue;
      }
      const parent = seen.get(ancestorId);
      if (parent) next.set(teamId, parent);
    }
    frontier = next;
  }
  return found;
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
  const roles = await readSoft(
    '/GroupTypeRoles',
    degraded,
    () => rockRead('/GroupTypeRoles', { $filter: `GroupTypeId eq ${SERVING_TEAM_GROUP_TYPE_ID}`, $select: 'Id,IsLeader', $top: 100 }),
    null as any[] | null,
  );
  const { roleIds, usedFallback } = leaderRoleIds(Array.isArray(roles) ? roles : null);

  const memberships = await readAll(
    '/GroupMembers',
    { filter: `PersonId eq ${personId} and GroupMemberStatus eq '1' and IsArchived eq false`, select: 'Id,GroupId,GroupRoleId,GroupTypeId' },
    true,
  );
  const groupIds = ledGroupIds(memberships, roleIds);

  const rows = await readByIds('/Groups', groupIds, 'Id,Name,GroupTypeId,CampusId,ParentGroupId,IsActive', { noCache: true });
  // Re-checked in memory so a malformed reply can never widen the set.
  const groups = new Map<number, any>(
    rows
      .filter((g) => groupIds.includes(Number(g.Id)) && Number(g.GroupTypeId) === SERVING_TEAM_GROUP_TYPE_ID && g.IsActive !== false)
      .map((g) => [Number(g.Id), g]),
  );
  const withoutCampus = new Map([...groups].filter(([, g]) => campusFromRockId(g.CampusId) === null));
  const ancestry = withoutCampus.size > 0 ? await campusFromAncestry(withoutCampus) : new Map<number, RunsheetCampusCode>();

  const teams: LeaderTeam[] = [...groups.values()]
    .map((g) => {
      const campus = campusFromRockId(g.CampusId) ?? ancestry.get(Number(g.Id)) ?? null;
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
