'use server';

import {
  KEY_ROLE_REFUSAL,
  applyKeyRoleChange,
  isPastService,
  type KeyRoleChangeInput,
  type KeyRoleChangeResult,
} from '@/lib/v3/keyRoles';
import { SIGNED_OUT_SAVE_MESSAGE, SIGNED_OUT_STATUS } from '@/lib/signedOut';
import { rockSyncRosterRole } from '@/server-actions/rockSyncRosterRole';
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
 * editor changed the role a moment ago. Anything Rock
 * does not apply (a refusal, an error, a read-back that disagrees) is one refusal that says nothing
 * changed. `unlinked` means Rock does not roster this role here: nothing is written to Rock and the
 * UI saves the typed name on the runsheet through its existing save path.
 */
export async function changeKeyRole(input: KeyRoleChangeInput): Promise<KeyRoleChangeResult> {
  const parsed = KeyRoleChangeInputSchema.safeParse(input);
  if (!parsed.success) return failed('invalid', 'Invalid key role change.');
  const { channelId, roleTitle, op, personId } = parsed.data;

  const gate = await gateKeyRoleEditor(channelId, SIGNED_OUT_SAVE_MESSAGE);
  if (!gate.ok) return gate.failure;
  const { channelName } = gate;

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

    if (op === 'add') {
      const members = await readTeamMembers(role);
      if (!members.some((m) => m.personId === personId)) return failed('not-on-team', NOT_ON_TEAM_MESSAGE);
    }

    const result = await rockSyncRosterRole({ channelName, roleTitle: role.roleTitle, change: { op, personId } });
    if (!result.success) {
      console.warn('[v3-key-roles] roster write refused:', result.error);
      return result.status === SIGNED_OUT_STATUS
        ? failed('signed-out', SIGNED_OUT_SAVE_MESSAGE, SIGNED_OUT_STATUS)
        : failed('rock-error', KEY_ROLE_REFUSAL);
    }

    // Rock's read-back is the truth: a change it does not show did not happen.
    // One person can hold two of a role's slots: they are listed once, as the team read lists them.
    const people = [...new Map(result.people.map((p) => [p.personId, p])).values()];
    const applied = people.some((p) => p.personId === personId) === (op === 'add');
    if (!applied) {
      console.warn('[v3-key-roles] roster read-back does not show the change');
      return failed('rock-error', KEY_ROLE_REFUSAL);
    }
    // The write reads the role again: another editor may have made this change since the read above.
    return { status: 'saved', people, ...(result.unchanged ? { unchanged: true } : {}) };
  } catch (error) {
    console.error('[v3-key-roles] change failed:', error instanceof Error ? error.message : error);
    return failed('rock-error', KEY_ROLE_REFUSAL);
  }
}
