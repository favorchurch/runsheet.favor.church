/**
 * The pure rules behind the read-only team view: how a person's initials are
 * drawn, which groups count as teams for a staff member, and which kind of
 * viewer someone is.
 */
import { CAMPUS_MINISTRY_TEAM_ROOT_IDS } from '@/lib/runsheetAccessRoots';
import type { ViewerKind } from '@/lib/v3/roster/viewer/viewerTypes';

/** Shown when Rock holds no name to take initials from. */
export const NO_INITIALS = '?';

const firstChar = (value: unknown): string => Array.from(String(value ?? '').trim())[0]?.toUpperCase() ?? '';

/** Two letters, the first of the first name and the first of the last name. `?` when Rock holds neither. */
export function initialsOf(row: { NickName?: unknown; FirstName?: unknown; LastName?: unknown }): string {
  const first = firstChar(row.NickName || row.FirstName);
  const last = firstChar(row.LastName);
  return `${first}${last}` || NO_INITIALS;
}

/**
 * Whether a group is a campus's own Ministry Teams root. The root is a
 * GroupType 23 group, but it is the folder the teams sit under and not a team.
 */
export function isMinistryTeamRoot(groupId: number): boolean {
  return Object.prototype.hasOwnProperty.call(CAMPUS_MINISTRY_TEAM_ROOT_IDS, groupId);
}

/**
 * What the person is to the roster: a leader of any team keeps the leader
 * path, otherwise staff, otherwise a team member. Nobody with no team is none.
 */
export function viewerKind(input: { leads: boolean; staff: boolean; teamCount: number }): ViewerKind {
  if (input.leads) return 'leader';
  if (input.staff) return 'staff';
  return input.teamCount > 0 ? 'member' : 'none';
}

/** The initials of a name typed or held only as text: its first and last word, without a guest mark. */
export function initialsFromName(name: string): string {
  const [first, ...rest] = name.replace(/\(guest\)\s*$/i, '').trim().split(/\s+/);
  return initialsOf({ NickName: first, LastName: rest[rest.length - 1] });
}

/**
 * The photo route a team grid loads a person's picture from. Only ever a same-origin path. `from`
 * is the first day of the read-only grid's window; the leader grid reads its one window and omits it.
 */
export function viewerPhotoPath(groupId: number, personId: number, from?: string): string {
  const path = `/api/v3/roster/photo?groupId=${groupId}&personId=${personId}`;
  return from ? `${path}&from=${from}` : path;
}

/** The photo route of the leader's picker: an active member of a team the signed-in person leads. */
export function pickerPhotoPath(groupId: number, personId: number): string {
  return `/api/v3/roster/photo/picker?groupId=${groupId}&personId=${personId}`;
}

/** The photo route of a service's Key roles. The role picker also names the role, for its team list. */
export function keyRolePhotoPath(channelId: number, personId: number, role?: string): string {
  const path = `/api/v3/keyRoles/photo?channelId=${channelId}&personId=${personId}`;
  return role ? `${path}&role=${encodeURIComponent(role)}` : path;
}
