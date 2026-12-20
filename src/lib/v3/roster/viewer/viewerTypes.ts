/**
 * Read-only team view (Runsheet V3): the shapes the viewer reads return. The
 * reads answer with the leader roster's LeaderReadResult, so a refused or
 * failed read looks the same on both surfaces.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { LeaderTeam, LookupNotice } from '@/lib/v3/roster/leader/leaderTypes';

/**
 * What the signed-in person is to the roster.
 * - leader: leads at least one GroupType 23 team and keeps the leader path.
 * - staff: Org Chart staff with a known own campus, who may read every team there.
 * - member: an active member of at least one team, in any role.
 * - none: no team to read.
 */
export type ViewerKind = 'leader' | 'staff' | 'member' | 'none';

/** A team whose roster the person may read. */
export interface ViewerTeam extends LeaderTeam {
  /** The person leads this team. Reading it here still gives no write. */
  led: boolean;
  /** Why it is readable: the person's own membership, or staff at the team's campus. A member who is also staff reads 'member'. */
  via: 'member' | 'staff';
}

export interface ViewerScope {
  personId: number;
  kind: ViewerKind;
  /** Every readable team, by campus, then name, then id. */
  teams: ViewerTeam[];
  /** Campuses of the readable teams, in team order. */
  campuses: RunsheetCampusCode[];
  /** Staff only: the own campus whose teams are all readable. Null for everyone else. */
  staffCampus: RunsheetCampusCode | null;
  usedLeaderRoleFallback: boolean;
  degraded: LookupNotice[];
}
