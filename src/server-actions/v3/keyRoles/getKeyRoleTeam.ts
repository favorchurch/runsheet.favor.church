'use server';

import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import {
  KEY_ROLE_TEAM_UNREADABLE,
  type KeyRoleTeamResult,
} from '@/lib/v3/keyRoles';
import {
  failed,
  gateKeyRoleEditor,
  readRolePeople,
  readTeamMembers,
  resolveRoleLinkage,
  rosterableRole,
} from './roleRock';
import { KeyRoleTeamInputSchema } from './schemas';

/**
 * What the Key roles picker lists for one role: who Rock has on it for this service, and the members
 * of the role's own Rock team to choose from. Editors of the runsheet's campus only.
 *
 * `unlinked` means Rock does not roster this role here, so the picker offers a typed name that is
 * saved on the runsheet only. A Rock read that fails is a failure, never an empty team.
 */
export async function getKeyRoleTeam(input: { channelId: number; roleTitle: string }): Promise<KeyRoleTeamResult> {
  const parsed = KeyRoleTeamInputSchema.safeParse(input);
  if (!parsed.success) return failed('invalid', 'Invalid key role request.');

  const gate = await gateKeyRoleEditor(parsed.data.channelId, SIGNED_OUT_MESSAGE);
  if (!gate.ok) return gate.failure;

  const role = rosterableRole(gate.channelName, parsed.data.roleTitle);
  if (!role) return { status: 'unlinked' };

  try {
    const linkage = await resolveRoleLinkage(gate.channelName, role);
    if (!linkage) return { status: 'unlinked' };
    const [onRole, members] = await Promise.all([readRolePeople(linkage), readTeamMembers(role)]);
    return { status: 'ok', roleTitle: role.roleTitle, onRole, members };
  } catch (error) {
    console.error('[v3-key-roles] team read failed:', error instanceof Error ? error.message : error);
    return failed('rock-error', KEY_ROLE_TEAM_UNREADABLE);
  }
}
