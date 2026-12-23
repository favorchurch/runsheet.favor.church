import 'server-only';

import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import type { LeaderTeam } from '@/lib/v3/roster/leader/leaderTypes';
import { campusToday } from '@/lib/v3/roster/rosterModel';
import { rockGetRosterAssignments } from '@/server-actions/rockGetRosterAssignments';
import { gateKeyRoleEditor, readTeamMembers, resolveRoleLinkage, rosterableRole } from '@/server-actions/v3/keyRoles/roleRock';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { readMemberPhotoIds } from '@/server-actions/v3/roster/leader/read/picker';
import { loadTeamGrid } from '@/server-actions/v3/roster/leader/read/teamGrid';
import { findLedTeam, resolveLeaderScope } from '@/server-actions/v3/roster/leader/scope/leaderScope';
import { isOnTeamGrid, readPhotoId, readPhotoIds } from '@/server-actions/v3/roster/viewer/viewerPhoto';
import { resolveViewerTeam } from '@/server-actions/v3/roster/viewer/viewerScope';
import { gridWindow } from '@/v3/roster/leader/leaderModel';
import { windowEnd } from '@/v3/roster/viewer/viewerModel';
import { photoIdAtPlace } from './placeCache';

/**
 * Where a picture may be seen, one function per place. Each answers with the pictured person's photo
 * id, or null for anyone who could not already see that person's name there. The gates are the
 * places' own; nothing here decides access by itself.
 */

const withPhoto = (people: readonly { personId: number | null; hasPhoto?: boolean }[]) =>
  people.flatMap((p) => (p.hasPhoto && p.personId !== null ? [p.personId] : []));

/**
 * The team grid: a team the signed-in person may read, and a person on its roster grid. One read of
 * the window on screen (`from`, or the leader grid's window) answers for everyone in it; anyone else
 * is asked about alone, by the grid's own rule.
 */
export function teamGridPhotoId(viewerPersonId: number, groupId: number, personId: number, from: string | null = null): Promise<number | null> {
  return photoIdAtPlace<{ team: LeaderTeam; photos: ReadonlyMap<number, number> }>(
    viewerPersonId,
    `grid:${groupId}:${from ?? ''}`,
    personId,
    async () => {
      const found = await resolveViewerTeam(viewerPersonId, groupId);
      if (!found) return null;
      const window = from ? { from, to: windowEnd(from) } : gridWindow(campusToday(found.team.campus));
      const grid = await loadTeamGrid(found.team, window.from, window.to, [...found.degraded]);
      const occupants = grid.occurrences.flatMap((o) => o.cells.flatMap((c) => c.occupants));
      return { team: found.team, photos: await readPhotoIds(withPhoto(occupants)) };
    },
    async ({ team }) => ((await isOnTeamGrid(team, personId)) ? readPhotoId(personId) : null),
  );
}

/** The leader's picker: a team the signed-in person leads, and an active member of it. */
export function pickerPhotoId(viewerPersonId: number, groupId: number, personId: number): Promise<number | null> {
  return photoIdAtPlace(viewerPersonId, `picker:${groupId}`, personId, async () => {
    const team = findLedTeam(await resolveLeaderScope(viewerPersonId), groupId);
    return team ? { photos: await readMemberPhotoIds(team) } : null;
  });
}

/** Who Rock has on a key role of a service the signed-in person can open. */
function onKeyRolePhotoId(viewerPersonId: number, channelId: number, personId: number): Promise<number | null> {
  return photoIdAtPlace(viewerPersonId, `roles:${channelId}`, personId, async () => {
    const access = await requireV3ChannelViewAccess(channelId);
    if (!access.allowed) return null;
    const roster = await rockGetRosterAssignments(access.channelName);
    if (!roster.success) return null;
    return { photos: await readPhotoIds(withPhoto(roster.roles.flatMap((r) => r.people))) };
  });
}

/** The members of one role's Rock team, for someone who may edit that service's key roles. */
function keyRoleTeamPhotoId(viewerPersonId: number, channelId: number, roleName: string, personId: number): Promise<number | null> {
  return photoIdAtPlace(viewerPersonId, `roleTeam:${channelId}:${roleName}`, personId, async () => {
    const gate = await gateKeyRoleEditor(channelId, SIGNED_OUT_MESSAGE);
    if (!gate.ok) return null;
    const role = rosterableRole(gate.channelName, `Roster: ${roleName}`);
    if (!role || !(await resolveRoleLinkage(gate.channelName, role))) return null;
    return { photos: await readPhotoIds(withPhoto(await readTeamMembers(role))) };
  });
}

/** Key roles: on one of the service's linked roles, or, for the role picker, on that role's team. */
export async function keyRolePhotoId(
  viewerPersonId: number,
  channelId: number,
  personId: number,
  roleName: string | null,
): Promise<number | null> {
  // The picker's team first, so its list is one team read and not a re-read of the roles per member.
  // A team that cannot be read still leaves the roles' own rule, which may allow the picture.
  const onTeam = roleName ? await keyRoleTeamPhotoId(viewerPersonId, channelId, roleName, personId).catch(() => null) : null;
  return onTeam ?? onKeyRolePhotoId(viewerPersonId, channelId, personId);
}
