import { ALL_CAMPUSES, type RunsheetCampusCode } from './runsheetCampus';
import { CAMPUS_GROW_TEAM_ROOT_IDS, CAMPUS_KIDS_TEAM_ROOT_IDS } from './runsheetAccessRoots';

/** Rock's Global Staff group id (cross-campus staff + Global runsheet view). */
export const GLOBAL_STAFF_GROUP_ID = 46;

/** Group ids that grant runsheet edit access across every campus. */
export const GLOBAL_EDIT_GROUP_IDS = [2, GLOBAL_STAFF_GROUP_ID, 32879, 4, 5] as const;

/** Rock group types that grant campus-scoped runsheet edit access. */
export const CAMPUS_EDIT_GROUP_TYPE_IDS = [28] as const;

/** Rock group types that grant campus-scoped runsheet view access. */
export const CAMPUS_VIEW_GROUP_TYPE_IDS = [23] as const;

/**
 * Group names ending this way are Events Teams. Every member, whatever the
 * role, may edit their team's campus runsheets (Rico, 2026-12-20: "Let all
 * Events Team members edit", own campus only).
 */
export const EVENTS_TEAM_NAME_PATTERN = /events team$/i;

/** Worship Teams; their Unit Heads may edit the team's campus runsheets. */
export const WORSHIP_TEAM_NAME_PATTERN = /worship team$/i;

/** GroupType 23 roles that may edit their Worship Team's campus runsheets (55 = Unit Head). */
export const WORSHIP_TEAM_EDITOR_ROLE_IDS = [55] as const;

/**
 * Department Admins live in Rock's "Access" tree (GroupType 28), outside the
 * Org Chart campus roots. They get a view-only scope: their own campus, or
 * every campus for GLB.
 */
export const DEPARTMENT_ADMIN_VIEW_GROUPS: Readonly<Record<number, RunsheetCampusCode | typeof ALL_CAMPUSES>> = {
  57919: 'MNL',
  57920: 'BNE',
  57921: 'SEL',
  103375: ALL_CAMPUSES,
};

/** GroupType 23 Captain role. Rico (2026-12-16): a Captain is never a team leader, on any path. */
export const CAPTAIN_ROLE_ID = 69;

/** Fallback only: Rock's GroupTypeRole.IsLeader lookup is authoritative. Never lists Captain. */
export const GROUP_TYPE_23_LEADER_ROLE_IDS = [20, 55, 75] as const;

export interface RunsheetPolicyMembership {
  groupId: number;
  groupTypeId: number;
  groupRoleId?: number;
}

export interface RunsheetPolicyGroup {
  groupId: number;
  groupTypeId: number;
  name?: string;
  parentGroupId?: number | null;
  campus?: RunsheetCampusCode | null;
}

export interface RunsheetAccessPolicyResult {
  editorGroupIds: string[];
  viewerGroupIds: string[];
  /** Campuses the user may view. */
  runsheetCampuses: string[];
  /** Campuses the user may edit; always a subset of `runsheetCampuses`. */
  runsheetEditCampuses: string[];
  /**
   * Campuses where Kids and Grow runsheets are open to the user as staff,
   * pastor, team leader, department head or Events Team member (or every
   * campus for a global edit group). Always a subset of `runsheetCampuses`.
   */
  teamRunsheetCampuses: string[];
  /** Campuses whose Kids Ministry Team the user belongs to. */
  kidsTeamCampuses: string[];
  /** Campuses whose Grow Team the user belongs to (Manila only today). */
  growTeamCampuses: string[];
  /**
   * Campuses of the user's Org Chart staff nodes (GroupType 28 under a campus
   * root). Used only as the home campus for staff whose Rock primary campus is
   * not one of the runsheet campuses (unset, or the Global data campus).
   */
  staffCampuses: string[];
  usedLeaderRoleFallback: boolean;
}

type PolicyGroupMap = ReadonlyMap<number, RunsheetPolicyGroup>;
type LeaderRoleIds = ReadonlySet<number>;

function isGlobalEditGroup(membership: RunsheetPolicyMembership, group?: RunsheetPolicyGroup): boolean {
  return (
    (GLOBAL_EDIT_GROUP_IDS as readonly number[]).includes(membership.groupId) ||
    (membership.groupTypeId === 1 && group?.name?.trim().toLowerCase() === 'glb | web developer')
  );
}

function resolveCampusFromAncestry(
  groupId: number,
  groupTypeId: number,
  groups: PolicyGroupMap,
  campusRoots: PolicyGroupMap,
): RunsheetCampusCode | null {
  let current: number | null = groupId;
  const seen = new Set<number>();

  while (current !== null && !seen.has(current)) {
    const group: RunsheetPolicyGroup | undefined = [campusRoots.get(current), groups.get(current)].find(
      (candidate) => candidate?.groupTypeId === groupTypeId,
    );
    if (group?.campus) return group.campus;
    seen.add(current);
    current = group?.parentGroupId ?? null;
  }

  return null;
}

/** The campus whose team root (Kids or Grow) contains this group, the group itself or an ancestor, if any. */
function resolveTeamRootCampus(
  groupId: number,
  groups: PolicyGroupMap,
  roots: Readonly<Record<number, RunsheetCampusCode>>,
): RunsheetCampusCode | null {
  let current: number | null = groupId;
  const seen = new Set<number>();

  while (current !== null && !seen.has(current)) {
    const rootCampus = roots[current];
    if (rootCampus) return rootCampus;
    seen.add(current);
    current = groups.get(current)?.parentGroupId ?? null;
  }

  return null;
}

function addUnique(target: string[], groupId: number): void {
  const value = String(groupId);
  if (!target.includes(value)) target.push(value);
}

/**
 * Apply the runsheet authorization table to Rock membership records.
 *
 * The resolver supplies group names, ancestry and the authoritative leader-role
 * set. This function intentionally has no Rock or session dependencies so each
 * access row can be tested without credentials or network calls.
 */
export function resolveRunsheetAccessPolicy(
  memberships: readonly RunsheetPolicyMembership[],
  groups: PolicyGroupMap,
  campusRoots: PolicyGroupMap,
  leaderRoleIds: LeaderRoleIds = new Set<number>(),
  leaderRoleLookupFailed = false,
): RunsheetAccessPolicyResult {
  const editorGroupIds: string[] = [];
  const viewerGroupIds: string[] = [];
  const runsheetCampuses: string[] = [];
  const runsheetEditCampuses: string[] = [];
  const teamRunsheetCampuses: string[] = [];
  const kidsTeamCampuses: string[] = [];
  const growTeamCampuses: string[] = [];
  const staffCampuses: string[] = [];
  // Captain is dropped from both the Rock lookup and the fallback list.
  const leaders: LeaderRoleIds = new Set(
    [...(leaderRoleIds.size > 0 ? leaderRoleIds : GROUP_TYPE_23_LEADER_ROLE_IDS)].filter((id) => id !== CAPTAIN_ROLE_ID),
  );
  const addCampus = (target: string[], campus: string) => {
    if (!target.includes(campus)) target.push(campus);
  };

  for (const membership of memberships) {
    const group = groups.get(membership.groupId);
    const roleId = Number(membership.groupRoleId);
    const isMinistryMember = (CAMPUS_VIEW_GROUP_TYPE_IDS as readonly number[]).includes(membership.groupTypeId);
    const isOrgUnit = (CAMPUS_EDIT_GROUP_TYPE_IDS as readonly number[]).includes(membership.groupTypeId);
    const groupName = group?.name?.trim() || '';
    const isEventsTeam = isMinistryMember && EVENTS_TEAM_NAME_PATTERN.test(groupName);
    const isWorshipUnitHead =
      isMinistryMember &&
      WORSHIP_TEAM_NAME_PATTERN.test(groupName) &&
      (WORSHIP_TEAM_EDITOR_ROLE_IDS as readonly number[]).includes(roleId);
    // Matched by group id alone: Rock can keep a stale GroupTypeId on the
    // membership row (e.g. 1 instead of 28 for MNL Department Admins).
    const departmentAdminScope = DEPARTMENT_ADMIN_VIEW_GROUPS[membership.groupId];

    let campus: string | null = null;
    let canEdit = false;
    let isTeamMember = false;
    let kidsCampus: RunsheetCampusCode | null = null;
    let growCampus: RunsheetCampusCode | null = null;

    if (isGlobalEditGroup(membership, group)) {
      // Every global match, including Dashboard Creator and WEB roles, must
      // carry the cross-campus scope or its edit role would see nothing.
      campus = ALL_CAMPUSES;
      canEdit = true;
      isTeamMember = true;
    } else if (departmentAdminScope) {
      campus = departmentAdminScope;
      isTeamMember = true;
    } else if (isOrgUnit) {
      // Org Chart staff edit their own campus. A GroupType 28 group outside
      // the campus roots (e.g. the "Access" tree) grants nothing.
      campus = resolveCampusFromAncestry(membership.groupId, membership.groupTypeId, groups, campusRoots);
      canEdit = true;
      isTeamMember = true;
      if (campus) addCampus(staffCampuses, campus);
    } else if (isMinistryMember) {
      // Every Ministry Team member gets a campus-wide view of their team's
      // campus (resolved from the team's ancestry, so a future campus only
      // needs its root registered). Edit is limited to every Events Team
      // member and Worship Team Unit Heads. The home-campus boundary in
      // lib/runsheetChannelAccess still applies on top.
      campus = resolveCampusFromAncestry(membership.groupId, membership.groupTypeId, groups, campusRoots);
      canEdit = isWorshipUnitHead || isEventsTeam;
      // Kids and Grow runsheets stay open to team leaders (any Ministry Team)
      // and the whole Events Team; other members are on their own team only.
      isTeamMember = isEventsTeam || leaders.has(roleId);
      kidsCampus = resolveTeamRootCampus(membership.groupId, groups, CAMPUS_KIDS_TEAM_ROOT_IDS);
      growCampus = resolveTeamRootCampus(membership.groupId, groups, CAMPUS_GROW_TEAM_ROOT_IDS);
    }

    if (!campus) continue;

    addCampus(runsheetCampuses, campus);
    addUnique(viewerGroupIds, membership.groupId);
    if (isTeamMember) addCampus(teamRunsheetCampuses, campus);
    if (kidsCampus) addCampus(kidsTeamCampuses, kidsCampus);
    if (growCampus) addCampus(growTeamCampuses, growCampus);
    if (canEdit) {
      addCampus(runsheetEditCampuses, campus);
      addUnique(editorGroupIds, membership.groupId);
    }
  }

  return {
    editorGroupIds,
    viewerGroupIds,
    runsheetCampuses,
    runsheetEditCampuses,
    teamRunsheetCampuses,
    kidsTeamCampuses,
    growTeamCampuses,
    staffCampuses,
    usedLeaderRoleFallback: leaderRoleLookupFailed,
  };
}

export { ALL_CAMPUSES };
