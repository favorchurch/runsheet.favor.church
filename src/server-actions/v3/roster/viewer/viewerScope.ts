import 'server-only';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { CAMPUS_ORG_UNIT_ROOT_IDS } from '@/lib/runsheetAccessRoots';
import { resolveRunsheetAccessPolicy, type RunsheetPolicyGroup } from '@/lib/runsheetAccessPolicy';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { ROCK_CAMPUS_CODES } from '@/lib/rosterAccess';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { ledGroupIds, leaderRoleIds, SERVING_TEAM_GROUP_TYPE_ID } from '@/lib/v3/roster/leader/leaderRules';
import type { LeaderTeam, LookupNotice } from '@/lib/v3/roster/leader/leaderTypes';
import { isMinistryTeamRoot, viewerKind } from '@/lib/v3/roster/viewer/viewerRules';
import type { ViewerScope, ViewerTeam } from '@/lib/v3/roster/viewer/viewerTypes';
import { campusTimeZone } from '@/lib/v3/roster/rosterModel';
import { groupIsActive, readAll, readByIds, readSoft, rockRead } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { resolveGroupCampuses } from '@/server-actions/v3/roster/leader/scope/groupCampus';

/** The Rock GroupType of an Org Chart staff node. The runsheet access policy treats membership in one as staff. */
const ORG_UNIT_GROUP_TYPE_ID = 28;

interface Membership {
  GroupId?: unknown;
  GroupRoleId?: unknown;
  GroupTypeId?: unknown;
}

interface MembershipAccess {
  memberships: Membership[];
  leadIds: Set<number>;
  usedLeaderRoleFallback: boolean;
  degraded: LookupNotice[];
}

/**
 * The person's active memberships, read fresh from Rock, and the teams they
 * lead among them. The lookups follow resolveLeaderScope: leader roles come
 * from Rock and fall back to the known ids, and a refusal on the memberships
 * throws LeaderRockRefused, so nothing is ever widened by a failed read.
 */
async function readMembershipAccess(personId: number): Promise<MembershipAccess> {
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
  return { memberships, leadIds: new Set(ledGroupIds(memberships, roleIds)), usedLeaderRoleFallback: usedFallback, degraded };
}

/** Group rows that are active GroupType 23 teams, as teams with their campus. Re-checked in memory so a malformed reply never widens the set. */
async function teamsFromRows(rows: readonly any[]): Promise<LeaderTeam[]> {
  const groups = rows.filter((g) => Number(g.GroupTypeId) === SERVING_TEAM_GROUP_TYPE_ID && groupIsActive(g));
  const campuses = await resolveGroupCampuses(groups);
  return groups.map((g) => {
    const campus = campuses.get(Number(g.Id)) ?? null;
    return { groupId: Number(g.Id), name: String(g.Name || '').trim(), campus, timeZone: campusTimeZone(campus) };
  });
}

const GROUP_SELECT = 'Id,Name,GroupTypeId,CampusId,ParentGroupId,IsActive';

const byCampusThenName = (a: LeaderTeam, b: LeaderTeam) =>
  (a.campus ?? '').localeCompare(b.campus ?? '') || a.name.localeCompare(b.name) || a.groupId - b.groupId;

/** The teams the person belongs to in any role: active GroupType 23 memberships, with the group read fresh. */
async function memberTeams(access: MembershipAccess): Promise<ViewerTeam[]> {
  const ids = access.memberships
    .filter((m) => Number(m.GroupTypeId) === SERVING_TEAM_GROUP_TYPE_ID)
    .map((m) => Number(m.GroupId))
    .filter((id) => Number.isInteger(id) && id > 0);
  const rows = (await readByIds('/Groups', ids, GROUP_SELECT, { noCache: true })).filter((g) => ids.includes(Number(g.Id)));
  return (await teamsFromRows(rows)).map((team) => ({ ...team, led: access.leadIds.has(team.groupId), via: 'member' as const }));
}

const ORG_UNIT_CAMPUS_ROOTS: ReadonlyMap<number, RunsheetPolicyGroup> = new Map(
  Object.entries(CAMPUS_ORG_UNIT_ROOT_IDS).map(([id, campus]) => [
    Number(id),
    { groupId: Number(id), groupTypeId: ORG_UNIT_GROUP_TYPE_ID, parentGroupId: null, campus },
  ]),
);

/**
 * The campus whose teams a staff member may read, or null when the person is
 * not staff or has no known own campus. Both halves reuse the runsheet access
 * rules instead of a second definition:
 * - staff: `resolveRunsheetAccessPolicy(...).staffCampuses` (src/lib/runsheetAccessPolicy.ts),
 *   the campuses of the person's active Org Chart nodes (GroupType 28 under a
 *   campus root), read fresh from Rock. A title never makes anyone staff.
 * - own campus: `runsheetHomeCampus(session)` (src/lib/runsheetChannelAccess.ts),
 *   the primary Rock campus, else the single Org Chart staff campus. Staff whose
 *   home campus is unknown, or is not one of their staff campuses, get none.
 */
async function staffCampusOf(access: MembershipAccess): Promise<RunsheetCampusCode | null> {
  const memberships = access.memberships.filter((m) => Number(m.GroupTypeId) === ORG_UNIT_GROUP_TYPE_ID);
  if (memberships.length === 0) return null;
  const home = runsheetHomeCampus(await getRockSession());
  if (!home) return null;
  const own = await readByIds('/Groups', memberships.map((m) => Number(m.GroupId)), 'Id,IsActive', { noCache: true });
  const active = new Set(own.filter(groupIsActive).map((g) => Number(g.Id)));
  const orgUnits = memberships.filter((m) => active.has(Number(m.GroupId)));
  if (orgUnits.length === 0) return null;
  const rows = await readAll('/Groups', { filter: `GroupTypeId eq ${ORG_UNIT_GROUP_TYPE_ID}`, select: 'Id,Name,GroupTypeId,ParentGroupId' });
  const groups = new Map<number, RunsheetPolicyGroup>(
    rows.map((g) => [
      Number(g.Id),
      {
        groupId: Number(g.Id),
        groupTypeId: Number(g.GroupTypeId) || ORG_UNIT_GROUP_TYPE_ID,
        name: g.Name,
        parentGroupId: g.ParentGroupId != null ? Number(g.ParentGroupId) : null,
      },
    ]),
  );
  const { staffCampuses } = resolveRunsheetAccessPolicy(
    orgUnits.map((m) => ({ groupId: Number(m.GroupId), groupTypeId: ORG_UNIT_GROUP_TYPE_ID, groupRoleId: Number(m.GroupRoleId) })),
    groups,
    ORG_UNIT_CAMPUS_ROOTS,
  );
  return staffCampuses.includes(home) ? home : null;
}

/** Rock's id for a campus code, for narrowing a group read. */
function rockCampusId(campus: RunsheetCampusCode): number {
  return Number(Object.entries(ROCK_CAMPUS_CODES).find(([, code]) => code === campus)?.[0]);
}

/** Every active team at a campus, by the same campus rule the leader scope uses (Rock campus, else the ministry root above). */
async function campusTeams(campus: RunsheetCampusCode): Promise<LeaderTeam[]> {
  // A group with no Rock campus can still sit under this campus's root, so those are read too and settled by ancestry.
  const rows = await readAll(
    '/Groups',
    {
      filter: `GroupTypeId eq ${SERVING_TEAM_GROUP_TYPE_ID} and IsActive eq true and (CampusId eq ${rockCampusId(campus)} or CampusId eq null)`,
      select: GROUP_SELECT,
    },
    true,
  );
  // A campus's Ministry Teams root is the folder the teams sit under, not a team.
  return (await teamsFromRows(rows)).filter((team) => team.campus === campus && !isMinistryTeamRoot(team.groupId));
}

/**
 * Every team the person may read, and what they are to the roster. Read fresh
 * from Rock and fail closed like resolveLeaderScope: a Rock refusal throws
 * LeaderRockRefused and no team is ever returned from a failed read.
 */
export async function resolveViewerScope(personId: number): Promise<ViewerScope> {
  const access = await readMembershipAccess(personId);
  const own = await memberTeams(access);
  const leads = own.some((t) => t.led);
  // Leaders keep the leader path, so a leader is never also looked up as staff.
  const staffCampus = leads ? null : await staffCampusOf(access);
  const teams = new Map<number, ViewerTeam>(own.map((t) => [t.groupId, t]));
  if (staffCampus) {
    for (const team of await campusTeams(staffCampus)) {
      if (!teams.has(team.groupId)) teams.set(team.groupId, { ...team, led: false, via: 'staff' });
    }
  }
  const list = [...teams.values()].sort(byCampusThenName);
  return {
    personId,
    kind: viewerKind({ leads, staff: staffCampus !== null, teamCount: list.length }),
    teams: list,
    campuses: [...new Set(list.map((t) => t.campus).filter((c): c is RunsheetCampusCode => c !== null))],
    staffCampus,
    usedLeaderRoleFallback: access.usedLeaderRoleFallback,
    degraded: access.degraded,
  };
}

/**
 * The one team the person may read, or null. A team outside their own teams and
 * their staff campus and a team that does not exist look the same. Unlike
 * resolveViewerScope it reads only that group, so paging a window stays cheap
 * for a staff member whose campus has many teams.
 */
export async function resolveViewerTeam(
  personId: number,
  groupId: number,
): Promise<{ team: ViewerTeam; degraded: LookupNotice[] } | null> {
  const access = await readMembershipAccess(personId);
  const own = await memberTeams(access);
  const mine = own.find((t) => t.groupId === groupId);
  if (mine) return { team: mine, degraded: access.degraded };
  // As in resolveViewerScope, a leader is never also looked up as staff.
  if (own.some((t) => t.led)) return null;
  const staffCampus = await staffCampusOf(access);
  if (!staffCampus || isMinistryTeamRoot(groupId)) return null;
  const rows = (await readByIds('/Groups', [groupId], GROUP_SELECT, { noCache: true })).filter((g) => Number(g.Id) === groupId);
  const [team] = await teamsFromRows(rows);
  return team?.campus === staffCampus ? { team: { ...team, led: false, via: 'staff' }, degraded: access.degraded } : null;
}

/** The viewer team with this id, or null. */
export function findViewerTeam(scope: ViewerScope, groupId: number): ViewerTeam | null {
  return scope.teams.find((t) => t.groupId === groupId) ?? null;
}
