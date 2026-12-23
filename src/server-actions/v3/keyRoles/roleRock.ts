import 'server-only';

import { SIGNED_OUT_SAVE_MESSAGE, SIGNED_OUT_STATUS } from '@/lib/signedOut';
import {
  getRockRosterRole,
  isRockLinkedCampus,
  usableRoleLocationIds,
  type RockRosterRole,
} from '@/lib/rockRosterRoles';
import { mergeRosterOccupants } from '@/lib/rockRosterSlots';
import { matchRockSchedule } from '@/lib/rockServiceSchedule';
import { personName } from '@/lib/v3/roster/leader/leaderRules';
import { initialsOf } from '@/lib/v3/roster/viewer/viewerRules';
import type { KeyRoleFailure, KeyRolePerson } from '@/lib/v3/keyRoles';
import {
  fetchRosterOccupants,
  fetchRosterScheduleMap,
} from '@/server-actions/internal/rockRosterQueries';
import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { readAll, readByIds } from '@/server-actions/v3/roster/leader/read/leaderRockReads';

export function failed(
  reason: KeyRoleFailure['reason'],
  error: string,
  httpStatus?: number,
): KeyRoleFailure {
  return httpStatus === undefined
    ? { status: 'failed', reason, error }
    : { status: 'failed', reason, error, httpStatus };
}

/**
 * The shared V3 edit gate. Only an editor of this runsheet's campus passes, so a viewer, a signed-out
 * caller or another campus's editor never reaches a Rock read or write. `signedOutMessage` is the
 * wording for the kind of action (a read must not claim a save was lost).
 */
export async function gateKeyRoleEditor(
  channelId: number,
  signedOutMessage: string,
): Promise<{ ok: true; channelName: string } | { ok: false; failure: KeyRoleFailure }> {
  const access = await requireV3ChannelEditAccess(channelId);
  if (access.allowed) return { ok: true, channelName: access.channelName };
  if (access.error === SIGNED_OUT_SAVE_MESSAGE) {
    return { ok: false, failure: failed('signed-out', signedOutMessage, SIGNED_OUT_STATUS) };
  }
  return { ok: false, failure: failed(access.notFound ? 'not-found' : 'unauthorized', access.error) };
}

/**
 * The role, when Rock can roster it on this runsheet's campus at all. Null is "unlinked": the role
 * has no Rock mapping, or the campus is not one Rock rosters. Needs no Rock call.
 */
export function rosterableRole(channelName: string, roleTitle: string): RockRosterRole | null {
  const role = getRockRosterRole(roleTitle);
  return role && isRockLinkedCampus(channelName) ? role : null;
}

export interface RoleLinkage {
  role: RockRosterRole;
  scheduleId: number;
  isoDate: string;
  /** The role's slots for this service, in fill order. */
  locationIds: number[];
}

/**
 * Which Rock service this runsheet is and which of the role's slots it has. Null when Rock does not
 * run the service or has no slot for the role: unlinked, so the typed name stays on the runsheet.
 * Uses the same cached schedule map as the roster read and write, so all three agree.
 */
export async function resolveRoleLinkage(
  channelName: string,
  role: RockRosterRole,
): Promise<RoleLinkage | null> {
  const { services, scheduleIdsByLocation } = await fetchRosterScheduleMap();
  const occurrence = matchRockSchedule(channelName, services);
  if (!occurrence) return null;
  const locationIds = usableRoleLocationIds(role, scheduleIdsByLocation, occurrence.scheduleId);
  if (locationIds.length === 0) return null;
  return { role, scheduleId: occurrence.scheduleId, isoDate: occurrence.isoDate, locationIds };
}

/** Who Rock has on the role for this service, once each, in slot order. */
export async function readRolePeople(linkage: RoleLinkage): Promise<KeyRolePerson[]> {
  const occupants = (
    await fetchRosterOccupants({
      scheduleId: linkage.scheduleId,
      isoDate: linkage.isoDate,
      locationIds: linkage.locationIds,
    })
  ).filter((o) => o.groupId === linkage.role.groupId);

  const people = new Map<number, KeyRolePerson>();
  for (const o of mergeRosterOccupants(occupants, linkage.locationIds)) {
    if (!people.has(o.personId)) people.set(o.personId, { personId: o.personId, name: o.name, initials: o.initials, hasPhoto: o.hasPhoto });
  }
  return [...people.values()];
}

const ROCK_RECORD_STATUS_ACTIVE = 3;
const ACTIVE_PERSON = `(RecordStatusValueId eq ${ROCK_RECORD_STATUS_ACTIVE} or RecordStatusValueId eq null) and IsDeceased eq false`;

/**
 * The active members of the role's own Rock team (its group), by name. Only the group's members:
 * never the campus, never a Rock-wide search. Name only, no contact details are selected.
 */
export async function readTeamMembers(role: RockRosterRole): Promise<KeyRolePerson[]> {
  const memberships = await readAll(
    '/GroupMembers',
    { filter: `GroupId eq ${role.groupId} and GroupMemberStatus eq '1' and IsArchived eq false`, select: 'Id,PersonId' },
    true,
  );
  const people = await readByIds(
    '/People',
    memberships.map((m) => Number(m.PersonId)),
    'Id,NickName,FirstName,LastName,PhotoId',
    { extraFilter: ACTIVE_PERSON, noCache: true },
  );
  const byId = new Map<number, KeyRolePerson>();
  for (const row of people) {
    const personId = Number(row.Id);
    const name = personName(row);
    if (Number.isInteger(personId) && personId > 0 && name && !byId.has(personId)) {
      byId.set(personId, { personId, name, initials: initialsOf(row), hasPhoto: Number(row.PhotoId) > 0 });
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name) || a.personId - b.personId);
}
