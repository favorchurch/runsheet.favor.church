'use client';

import { loadActions } from '@/v3/recovery/loadActions';
import { ROLE_UNCONFIRMED, type KeyRoleChangeOp } from '@/lib/v3/keyRoles';
import { keyRolePhotoPath } from '@/lib/v3/roster/viewer/viewerRules';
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
  // For a failure that can follow a write: the runsheet may hold the name.
  const unconfirmed: TypedRoleResult = { status: 'failed', error: ROLE_UNCONFIRMED };
  const [{ rockGetRunsheetDetails }, { isPersonColumn }, { VITAL_ROLES }, { isRestrictedColumn }] = await loadActions(() =>
    Promise.all([
      import('@/server-actions/rockGetRunsheetDetails'),
      import('@/constants/runsheetColumns'),
      import('@/lib/eventTeamRoster'),
      import('@/lib/v3/plan/planModel'),
    ]),
  );
  const details = await rockGetRunsheetDetails(channelId);
  if (!details.success || !details.data) return failed;

  // The column the plan reads a typed role from.
  const columns = details.data.columns.filter((col) => !isRestrictedColumn(col));
  const key = (columns.find(isPersonColumn) ?? columns[0])?.key;
  if (!key) return failed;

  const title = rosterTitle(role);
  const row = details.data.items.find((item) => item.title === title);
  const read = row?.attributeValues?.[key] ?? '';
  const change = (before: string) => {
    const now = splitNames(before);
    return { names: applyTypedName(now, op, name), done: now.includes(name) === (op === 'add') };
  };

  if (row && typeof row.id === 'number') {
    const { saveField } = await loadActions(() => import('@/server-actions/v3/plan/saveField'));
    // Rock's readable text of a person cell can lag the value just written, so a read that still shows what
    // this picker replaced is tried as that lag first. A conflict says another editor put the old value back.
    const mine = written.get(role);
    for (const before of mine?.from === read ? [mine.to, read] : [read]) {
      const { names, done } = change(before);
      // Another editor made this change already: nothing to write, and nothing of ours to undo.
      if (done && before === read) return { status: 'saved', names, unchanged: true };
      const value = names.join(', ');
      const result = await saveField({ channelId, itemId: row.id, field: key, baseValue: before, value });
      if (result.status === 'saved') {
        written.set(role, { from: read, to: value });
        // Rock held the new value before this save: another editor got there after the read above.
        const already = done || result.history.reason === 'unchanged';
        return { status: 'saved', names, ...(already ? { unchanged: true } : {}) };
      }
      if (result.status !== 'conflict') return result.reason === 'rock-error' ? unconfirmed : failed;
      written.delete(role);
    }
    return failed;
  }

  const { names, done } = change(read);
  if (done) return { status: 'saved', names, unchanged: true };
  const { rockBulkSaveRunsheetItems } = await loadActions(() => import('@/server-actions/rockBulkSaveRunsheetItems'));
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
        attributeValues: { [key]: names.join(', ') },
      },
    ],
    [],
  );
  if (result.success) return { status: 'saved', names };
  // Only a signed-out refusal carries a status, and it comes before any write.
  return result.status === undefined ? unconfirmed : failed;
}

/** The picker on a real runsheet. Every action authorizes the caller on the server and loads on first use. */
export function connectKeyRoleSource(channelId: number): KeyRoleSource {
  const written = new Map<string, { from: string; to: string }>();
  return {
    readTeam: async (role) => {
      const { getKeyRoleTeam } = await loadActions(() => import('@/server-actions/v3/keyRoles/getKeyRoleTeam'));
      return getKeyRoleTeam({ channelId, roleTitle: rosterTitle(role) });
    },
    change: async (role, op, person) => {
      const { changeKeyRole } = await loadActions(() => import('@/server-actions/v3/keyRoles/changeKeyRole'));
      return changeKeyRole({ channelId, roleTitle: rosterTitle(role), op, personId: person.personId });
    },
    searchPeople: async (query) => {
      const { searchRockPeople } = await loadActions(() => import('@/server-actions/searchRockPeople'));
      return [...new Set((await searchRockPeople(query)).map((person) => person.name))];
    },
    saveTyped: (role, op, name) => saveTypedRole(channelId, written, role, op, name),
    photoSrc: (personId, role) => keyRolePhotoPath(channelId, personId, role),
  };
}
