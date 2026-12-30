'use server';

import { assertCallerMaySend, assertCallerMayWrite, CallerRefused } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { SIGNED_OUT_SAVE_MESSAGE, SIGNED_OUT_STATUS, sessionOrSignedOut } from '@/lib/signedOut';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import {
  getRockRosterRole,
  isRockLinkedCampus,
  usableRoleLocationIds,
} from '@/lib/rockRosterRoles';
import { planRosterSlots, type RosterOccupant } from '@/lib/rockRosterSlots';
import { matchRockSchedule } from '@/lib/rockServiceSchedule';
import { extractChannelDate } from '@/lib/runsheetDate';
import { ROLE_UNCONFIRMED } from '@/lib/v3/keyRoles';
import { RockHttpError, rockGet, rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import {
  fetchRosterOccupants,
  fetchRosterScheduleMap,
} from '@/server-actions/internal/rockRosterQueries';
import { WriteLockBusyError, rosterLockKey, withWriteLock } from '@/server-actions/internal/writeLock';
import { invalidateRosterCache } from '@/server-actions/v3/internal/rosterCache';
import { readTeamMembers } from '@/server-actions/v3/keyRoles/roleRock';

export interface RockSyncRosterRoleResult {
  success: boolean;
  /** 403 when the save was refused because the person is signed out. */
  status?: number;
  people: { personId: number; name: string }[];
  /** A `change` Rock holds that may not be this call's: it was already true, or a request failed after a write. */
  unchanged?: true;
  /** A `change` that may have reached Rock in part or in full, and Rock could not settle which. */
  unconfirmed?: true;
  /** Set when `error` is the caller's refusal or the busy-lock message, to pass on unchanged. */
  ownMessage?: 'refused' | 'busy';
  error?: string;
}

const REJECTED = 'Rock rejected the roster change. Nothing was saved.';

function fail(error: string): RockSyncRosterRoleResult {
  return { success: false, people: [], error };
}

/** A failure whose message is the refusal or busy-lock message itself, for the caller to pass on unchanged. */
function ownMessageFailure(error: string, kind: 'refused' | 'busy'): RockSyncRosterRoleResult {
  return { ...fail(error), ownMessage: kind };
}

function isPastChannel(channelName: string): boolean {
  const date = extractChannelDate(channelName);
  if (!date) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return date.getTime() < today.getTime();
}

/** One person added to or removed from a role, leaving everyone else on it as Rock has them. */
export interface RockRosterRoleChange {
  op: 'add' | 'remove';
  personId: number;
}

export type RockSyncRosterRoleInput = { channelName: string; roleTitle: string } & (
  | { personIds: number[]; change?: never }
  | { change: RockRosterRoleChange; personIds?: never }
);

/** Everyone now in the role, once each, plus or minus the one person. */
function rosterAfterChange(occupants: { personId: number }[], change: RockRosterRoleChange): number[] {
  const current = [...new Set(occupants.map((o) => o.personId))];
  return change.op === 'add'
    ? [...new Set([...current, change.personId])]
    : current.filter((id) => id !== change.personId);
}

const peopleOf = (occupants: RosterOccupant[]) => occupants.map((o) => ({ personId: o.personId, name: o.name }));

/**
 * What became of a `change`, from the role as Rock shows it after the writes. `failed` means a request
 * failed on the way, `unsettled` that Rock may hold, or still be making, something this read cannot show.
 * "Nothing was saved" needs Rock to be settled and the person to hold every slot they held before: someone
 * taken off one of two slots is neither removed nor as they were.
 */
function changeOutcome(
  change: RockRosterRoleChange,
  before: RosterOccupant[],
  after: RosterOccupant[],
  { failed, unsettled }: { failed: boolean; unsettled: boolean },
): RockSyncRosterRoleResult {
  const slots = after.filter((o) => o.personId === change.personId).map((o) => o.attendanceId);
  if (slots.length > 0 === (change.op === 'add')) {
    return { success: true, people: peopleOf(after), ...(failed ? { unchanged: true } : {}) };
  }
  const asBefore = !unsettled && before.every((o) => o.personId !== change.personId || slots.includes(o.attendanceId));
  return asBefore ? fail(REJECTED) : { ...fail(ROLE_UNCONFIRMED), unconfirmed: true };
}

/**
 * Writes one roster role back to Rock Group Scheduler.
 *
 * Only the named role is touched. Removals unschedule; additions are created
 * confirmed; anyone who stays keeps their existing assignment untouched. A
 * rejected plan applies nothing at all.
 *
 * Give `personIds` to set the whole role (anyone missing from it is
 * unscheduled), or `change` to add or remove exactly one person against the
 * occupants read here, so a person another editor added a moment ago is never
 * touched. When a request fails after a `change` began writing, Rock is read
 * again and the result is what Rock shows; nothing is written to compensate. An
 * occurrence opened for an add that then failed is left in place. In that case, or
 * when Rock had not finished answering the failed request, the result is
 * unconfirmed rather than "nothing was saved".
 */
export async function rockSyncRosterRole(input: RockSyncRosterRoleInput): Promise<RockSyncRosterRoleResult> {
  const { channelName, roleTitle, change } = input;
  if (change && (!Number.isSafeInteger(change.personId) || change.personId <= 0 || (change.op !== 'add' && change.op !== 'remove'))) {
    return fail('This roster change is not valid.');
  }

  const session = await sessionOrSignedOut(getRockSession);
  if (!session) return { ...fail(SIGNED_OUT_SAVE_MESSAGE), status: SIGNED_OUT_STATUS };
  // The same per-channel gate every other mutation uses: a coarse "is an
  // editor" check would let a Grow-only Head, or an editor scoped to another
  // campus, write MNL service rosters straight into Rock.
  const access = await assertRunsheetEditAccess(session, channelName);
  if (!access.allowed) {
    return fail(access.error || 'You do not have permission to edit this roster.');
  }
  if (isPastChannel(channelName)) {
    return fail('This runsheet is in the past, so its roster can no longer be changed.');
  }

  const role = getRockRosterRole(roleTitle);
  if (!role || !isRockLinkedCampus(channelName)) {
    return fail('This role is not linked to Rock.');
  }

  try {
    // Same cached map the read uses, so the two always agree on which team
    // runs which service.
    const { services, scheduleIdsByLocation } = await fetchRosterScheduleMap();

    const occurrence = matchRockSchedule(channelName, services);
    if (!occurrence) return fail('This runsheet does not match a Rock service.');

    // Only the slots this role really has for this service. Empty means Rock has
    // nowhere to put anyone, so the role stays free text and nothing is written.
    const usableLocationIds = usableRoleLocationIds(
      role,
      scheduleIdsByLocation,
      occurrence.scheduleId,
    );
    if (usableLocationIds.length === 0) {
      return fail('Rock does not schedule this role for this service.');
    }

    // Refuse a read-lane caller before asking for any lock.
    assertCallerMayWrite({ method: 'PUT', path: '/Attendances' });

    return await withWriteLock(rosterLockKey(role.groupId, occurrence.isoDate), async () => {
      // Same shared reader the card uses, so the two can never disagree about who
      // is currently in the role (or about Rock's RSVP encoding).
      const readOccupants = async () =>
        (
          await fetchRosterOccupants({
            scheduleId: occurrence.scheduleId,
            isoDate: occurrence.isoDate,
            locationIds: usableLocationIds,
          })
        ).filter((o) => o.groupId === role.groupId);
      const occupants = await readOccupants();

      const occurrenceIdByLocation = new Map<number, number>(
        (
          ((await rockGet(
            '/AttendanceOccurrences',
            {
              $filter: [
                `ScheduleId eq ${occurrence.scheduleId}`,
                `OccurrenceDate eq datetime'${occurrence.isoDate}T00:00:00'`,
                `GroupId eq ${role.groupId}`,
                `(${usableLocationIds.map((id) => `LocationId eq ${id}`).join(' or ')})`,
              ].join(' and '),
              $select: 'Id,LocationId',
            },
            true,
          )) || []) as any[]
        ).map((o) => [o.LocationId, o.Id]),
      );

      const personIds = change
        ? rosterAfterChange(occupants, change)
        : (input.personIds as number[]);
      const unchanged = change !== undefined && occupants.some((o) => o.personId === change.personId) === (change.op === 'add');
      // Already true, so there is nothing to write, and no slot rule to apply to people left as they are.
      if (unchanged) {
        return { success: true, people: peopleOf(occupants), unchanged };
      }
      const plan = planRosterSlots(occupants, personIds, usableLocationIds);
      if (plan.error) return fail(plan.error);
      // This action can be called directly, so the team rule holds here and not only in changeKeyRole.
      if (change?.op === 'add' && !(await readTeamMembers(role)).some((m) => m.personId === change.personId)) {
        return fail("Only members of this role's Rock team can be added to it.");
      }

      // Set before the request, so an occurrence Rock opened without a usable answer counts.
      let opening = false;
      /** Applies the plan. Returns why it stopped when Rock gave no slot to put someone in. */
      const applyPlan = async (): Promise<string | null> => {
        // Removals first, so a swap frees the slot before it is refilled.
        for (const attendanceId of plan.removes) {
          await rockPut('/Attendances/ScheduledPersonRemove', { attendanceId });
        }

        for (const add of plan.adds) {
          let occurrenceId = occurrenceIdByLocation.get(add.locationId);
          if (!occurrenceId) {
            opening = true;
            const created = await rockPost('/AttendanceOccurrences', {
              GroupId: role.groupId,
              LocationId: add.locationId,
              ScheduleId: occurrence.scheduleId,
              OccurrenceDate: `${occurrence.isoDate}T00:00:00`,
            });
            occurrenceId = typeof created === 'number' ? created : created?.Id;
            if (!occurrenceId) return 'Rock could not open a schedule slot for this role.';
            occurrenceIdByLocation.set(add.locationId, occurrenceId);
          }
          await rockPut('/Attendances/ScheduledPersonAddConfirmed', {
            personId: add.personId,
            attendanceOccurrenceId: occurrenceId,
          });
        }
        return null;
      };

      const write = async () => {
        try {
          return await applyPlan();
        } catch (err) {
          // Rock may have made the change all the same, so no runsheet may go on showing the names from before.
          invalidateRosterCache();
          throw err;
        }
      };

      // Both before the first removal, so a refused change writes nothing. Rock messages those added as confirmed.
      assertCallerMayWrite({
        method: 'PUT',
        path: plan.removes.length > 0 ? '/Attendances/ScheduledPersonRemove' : '/Attendances/ScheduledPersonAddConfirmed',
      });
      if (plan.adds.length > 0) assertCallerMaySend(plan.adds.map((add) => ({ id: String(add.personId) })));

      // Read back rather than trusting the plan: Rock is the source of truth, and
      // a partially-applied write must surface as what actually happened.
      if (!change) {
        const stopped = await write();
        return stopped ? fail(stopped) : { success: true, people: peopleOf(await readOccupants()) };
      }

      try {
        const stopped = await write();
        if (stopped) throw new Error(stopped);
        return changeOutcome(change, occupants, await readOccupants(), { failed: false, unsettled: opening });
      } catch (err) {
        console.error('Rock roster change failed after a write was sent:', err);
        const now = await readOccupants().catch(() => null);
        // A timeout, a lost connection or a gateway error can come back while Rock is still making the change.
        const answered = err instanceof RockHttpError && err.status <= 500;
        return now ? changeOutcome(change, occupants, now, { failed: true, unsettled: opening || !answered }) : { ...fail(ROLE_UNCONFIRMED), unconfirmed: true };
      }
    });
  } catch (err) {
    if (err instanceof CallerRefused) return ownMessageFailure(err.message, 'refused');
    if (err instanceof WriteLockBusyError) return ownMessageFailure(err.message, 'busy');
    console.error('Error writing Rock roster assignment:', err);
    return fail(REJECTED);
  }
}
