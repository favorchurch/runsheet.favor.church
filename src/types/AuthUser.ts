import { UserProfile } from '@auth0/nextjs-auth0/client';
import type { AccessDiagnostics } from '@/lib/accessDiagnostics';

export interface AuthContact {
  id: number;
  primaryAliasId?: number;
  firstName?: string;
  lastName?: string;
  nickName?: string;
  fullName?: string;
  email?: string;
  campusId?: number | null;
}

/**
 * A Connect group section (Rock GroupType 24) the user has some authority over.
 *
 * `kind` is derived from the section's name — Rock encodes the level in the
 * title, e.g. `Region // North` or `Cluster // Ortigas`.
 */
export interface SectionAccess {
  sectionId: number;
  name: string;
  campusId?: number | null;
  kind: 'region' | 'cluster' | 'department';
}

/**
 * What the signed-in user may reach.
 *
 * The section and group fields are inherited from the Connect portal this app
 * was split out of. `rockResolveAccess` resolves `campusIds` and
 * `runsheetCampuses`, so the rest are always empty — the section-scoped
 * helpers in `auth0-hooks/server` are dormant until that resolver is
 * extended again.
 */
export interface AuthAccess {
  campusIds: number[];
  connectLeaderGroupIds: number[];
  regionalLeaderSections: SectionAccess[];
  clusterHeadSections: SectionAccess[];
  departmentHeadSections: SectionAccess[];
  /**
   * Which runsheet campuses (by code, e.g. `MNL`/`BNE`/`SEL`) this user may
   * see, derived from their Rock group membership (see `rockResolveAccess`
   * and `lib/runsheetCampus.ts`). Contains `'ALL'` instead for Global Staff /
   * Rock Administration, who bypass campus filtering entirely.
   */
  runsheetCampuses: string[];
  /**
   * Campuses the user may edit (subset of `runsheetCampuses`). Optional for
   * legacy session decoding, but missing edit scope never grants edit access.
   */
  runsheetEditCampuses?: string[];
  /**
   * Campuses where the user is on the team side of Kids and Grow runsheets:
   * staff, pastor, team leader, department head or Events Team member (or
   * `'ALL'` for a global edit group). Missing means none, so Kids and Grow
   * stay closed to a session without it. The session cache key is versioned,
   * so every cached session is re-resolved with the claim after a deploy.
   */
  teamRunsheetCampuses?: string[];
  /** Campuses whose Kids Ministry Team (or a group under it) the user belongs to. */
  kidsTeamCampuses?: string[];
  /** Campuses whose Grow Team (or a group under it) the user belongs to. */
  growTeamCampuses?: string[];
  /** Whether the user has an active GroupType 23 (Ministry Team) membership. */
  isMinistryTeamVolunteer?: boolean;
  /**
   * Home campus for staff whose Rock primary campus is unset or not a
   * runsheet campus: their single Org Chart staff campus. Never set when the
   * primary campus is a runsheet campus or the staff campus is ambiguous.
   */
  staffHomeCampus?: string;
}

export type AuthRolesMap = Record<string, string[]>;

export type AuthUser = UserProfile & {
  contact?: AuthContact;
  contacts?: string[];
  rolesMap?: AuthRolesMap;
  access?: AuthAccess;
  isMinistryTeamVolunteer?: boolean;
  accessResolutionFailed?: boolean;
  rosterLookupFailed?: boolean;
  accessDiagnostics?: AccessDiagnostics;
};
