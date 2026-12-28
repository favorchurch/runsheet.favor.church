'use server';

import {
  KEY_ROLE_REFUSAL,
  ROLE_UNCONFIRMED,
  applyKeyRoleChange,
  isPastService,
  type KeyRoleChangeInput,
  type KeyRoleChangeResult,
} from '@/lib/v3/keyRoles';
import { SIGNED_OUT_SAVE_MESSAGE, SIGNED_OUT_STATUS } from '@/lib/signedOut';
import { rockSyncRosterRole } from '@/server-actions/rockSyncRosterRole';
import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import {
  failed,
  gateKeyRoleEditor,
  readRolePeople,
  readTeamMembers,
  resolveRoleLinkage,
  rosterableRole,
} from './roleRock';
import { KeyRoleChangeInputSchema } from './schemas';

const PAST_MESSAGE = 'This runsheet is in the past, so its roster can no longer be changed.';
const NOT_ON_TEAM_MESSAGE = 'Only members of this role\'s Rock team can be added to it.';

/**
 * Adds or removes one person on one key role in Rock's Group Scheduler, saved at once. Undo is the
 * opposite change through this same action.
 *
 * The write is `rockSyncRosterRole`, the roster write the classic runsheet uses, with its own
 * authorization, past-date and linked-campus guards: this action gives it a single-person `change`
 * rather than the whole list, so it touches only that role and only that person, even when another
 * editor changed the role a moment ago. Anything Rock does not apply (a refusal, an error, a read-back
 * that disagrees) is one refusal that says nothing changed. A caller who may not write, and a roster lock held
 * by someone else, get their own message and nothing is written. A change that may have reached Rock, and
 * that Rock cannot settle, says it is unconfirmed instead, and so does a failed add that asked Rock to
 * open an occurrence or that Rock had not finished answering. `unlinked` means Rock does not roster
 * this role here: nothing is written to Rock and the UI saves the typed name on the runsheet through
 * its existing save path.
 */
export async function changeKeyRole(input: KeyRoleChangeInput): Promise<KeyRoleChangeResult> {
  const parsed = KeyRoleChangeInputSchema.safeParse(input);
  if (!parsed.success) return failed('invalid', 'Invalid key role change.');
  const { channelId, roleTitle, op, personId } = parsed.data;

  const gate = await gateKeyRoleEditor(channelId, SIGNED_OUT_SAVE_MESSAGE);
  if (!gate.ok) return gate.failure;
  const { channelName } = gate;
  const refused = callerRefusal({ method: 'PUT', path: '/Attendances' });
  if (refused) return failed('unauthorized', refused);

  const role = rosterableRole(channelName, roleTitle);
  if (!role) return { status: 'unlinked' };
  if (isPastService(channelName)) return failed('past', PAST_MESSAGE);

  try {
    const linkage = await resolveRoleLinkage(channelName, role);
    if (!linkage) return { status: 'unlinked' };

    const current = await readRolePeople(linkage);
    const { unchanged } = applyKeyRoleChange(
      current.map((p) => p.personId),
      op,
      personId,
    );
    if (unchanged) return { status: 'saved', people: current, unchanged };

    const members = op === 'add' ? await readTeamMembers(role) : [];
    if (op === 'add') {
      if (!members.some((m) => m.personId === personId)) return failed('not-on-team', NOT_ON_TEAM_MESSAGE);
    }

    const result = await rockSyncRosterRole({ channelName, roleTitle: role.roleTitle, change: { op, personId } });
    if (!result.success) {
      console.warn('[v3-key-roles] roster write refused:', result.error);
      if (result.ownMessage) return failed(result.ownMessage === 'refused' ? 'unauthorized' : 'rock-error', result.error ?? KEY_ROLE_REFUSAL);
      if (result.unconfirmed) return failed('rock-error', ROLE_UNCONFIRMED);
      return result.status === SIGNED_OUT_STATUS
        ? failed('signed-out', SIGNED_OUT_SAVE_MESSAGE, SIGNED_OUT_STATUS)
        : failed('rock-error', KEY_ROLE_REFUSAL);
    }

    // One person can hold two of a role's slots: they are listed once, as the team read lists them.
    // Initials and photo flags come from the reads above; the write answers with names only.
    const known = new Map([...members, ...current].map((p) => [p.personId, p]));
    const people = [...new Map(result.people.map((p) => [p.personId, { ...known.get(p.personId), ...p }])).values()];
    // The write reads the role itself, so it can find the change is not known to be this one's.
    return { status: 'saved', people, ...(result.unchanged ? { unchanged: true } : {}) };
  } catch (error) {
    console.error('[v3-key-roles] change failed:', error instanceof Error ? error.message : error);
    return failed('rock-error', KEY_ROLE_REFUSAL);
  }
}
