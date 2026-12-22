'use client';

import type { KeyRoleChangeOp } from '@/lib/v3/keyRoles';
import { TYPED_ROLE_REFUSAL, applyTypedName, splitNames, type KeyRoleSource, type TypedRoleResult } from './source';

const rosterTitle = (role: string) => `Roster: ${role}`;

/**
 * Adds or removes one name in the runsheet's own `Roster: <role>` row, the row the classic runsheet
 * types unlinked roles into. The row is read fresh, so another editor's names are kept.
 */
async function saveTypedRole(
  channelId: number,
  written: Map<string, { from: string; to: string }>,
  role: string,
  op: KeyRoleChangeOp,
  name: string,
): Promise<TypedRoleResult> {
  const failed: TypedRoleResult = { status: 'failed', error: TYPED_ROLE_REFUSAL };
  const [{ rockGetRunsheetDetails }, { isPersonColumn }, { VITAL_ROLES }, { isRestrictedColumn }] = await Promise.all([
    import('@/server-actions/rockGetRunsheetDetails'),
    import('@/constants/runsheetColumns'),
    import('@/lib/eventTeamRoster'),
    import('@/lib/v3/plan/planModel'),
  ]);
  const details = await rockGetRunsheetDetails(channelId);
  if (!details.success || !details.data) return failed;

  // The column the plan reads a typed role from.
  const columns = details.data.columns.filter((col) => !isRestrictedColumn(col));
  const key = (columns.find(isPersonColumn) ?? columns[0])?.key;
  if (!key) return failed;

  const title = rosterTitle(role);
  const row = details.data.items.find((item) => item.title === title);
  const read = row?.attributeValues?.[key] ?? '';
  // Rock's readable text of a person cell can lag the value just written. A read that still shows what
  // this picker replaced is that lag; were it not, the save below would be refused as a conflict.
  const mine = written.get(role);
  const before = mine && mine.from === read ? mine.to : read;
  const now = splitNames(before);
  // Another editor made this change already: nothing to write, and nothing of ours to undo.
  if (now.includes(name) === (op === 'add')) return { status: 'saved', names: now, unchanged: true };
  const names = applyTypedName(now, op, name);
  const value = names.join(', ');

  if (row && typeof row.id === 'number') {
    const { saveField } = await import('@/server-actions/v3/plan/saveField');
    const result = await saveField({ channelId, itemId: row.id, field: key, baseValue: before, value });
    if (result.status !== 'saved') return failed;
    written.set(role, { from: read, to: value });
    return { status: 'saved', names };
  }
  const { rockBulkSaveRunsheetItems } = await import('@/server-actions/rockBulkSaveRunsheetItems');
  const result = await rockBulkSaveRunsheetItems(
    channelId,
    [
      {
        id: `new_roster_${role.replace(/\s+/g, '_')}`,
        isNew: true,
        title,
        // Before every activity, in role order, as the classic runsheet creates these rows.
        order: -100 + VITAL_ROLES.findIndex((vital) => vital === role),
        duration: 0,
        attributeValues: { [key]: value },
      },
    ],
    [],
  );
  return result.success ? { status: 'saved', names } : failed;
}

/** The picker on a real runsheet. Every action authorizes the caller on the server and loads on first use. */
export function connectKeyRoleSource(channelId: number): KeyRoleSource {
  const written = new Map<string, { from: string; to: string }>();
  return {
    readTeam: async (role) => {
      const { getKeyRoleTeam } = await import('@/server-actions/v3/keyRoles/getKeyRoleTeam');
      return getKeyRoleTeam({ channelId, roleTitle: rosterTitle(role) });
    },
    change: async (role, op, person) => {
      const { changeKeyRole } = await import('@/server-actions/v3/keyRoles/changeKeyRole');
      return changeKeyRole({ channelId, roleTitle: rosterTitle(role), op, personId: person.personId });
    },
    searchPeople: async (query) => {
      const { searchRockPeople } = await import('@/server-actions/searchRockPeople');
      return [...new Set((await searchRockPeople(query)).map((person) => person.name))];
    },
    saveTyped: (role, op, name) => saveTypedRole(channelId, written, role, op, name),
  };
}
