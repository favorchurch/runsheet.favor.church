import 'server-only';

import { campusFromRockId, campusOfMinistryRoot } from '@/lib/v3/roster/leader/leaderRules';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { readByIds } from '@/server-actions/v3/roster/leader/read/leaderRockReads';

/** How far up a group's parent chain the campus is looked for when the group has no Rock campus. */
const MAX_ANCESTRY_DEPTH = 10;

/**
 * Campus of groups that carry no Rock campus: the campus ministry root above
 * them. Walks one parent level per read, so a deep chain costs one read a level,
 * and stops at the depth limit, so a parent cycle ends.
 */
async function campusFromAncestry(groups: Map<number, any>): Promise<Map<number, RunsheetCampusCode>> {
  const found = new Map<number, RunsheetCampusCode>();
  // group id -> the ancestor currently being checked
  let frontier = new Map<number, number>();
  for (const [id, group] of groups) {
    if (group.ParentGroupId != null) frontier.set(id, Number(group.ParentGroupId));
  }
  const parentOf = new Map<number, number | null>();
  for (let depth = 0; depth < MAX_ANCESTRY_DEPTH && frontier.size > 0; depth++) {
    const unread = [...new Set(frontier.values())].filter((id) => !parentOf.has(id) && !campusOfMinistryRoot(id));
    for (const row of await readByIds('/Groups', unread, 'Id,ParentGroupId')) {
      parentOf.set(Number(row.Id), row.ParentGroupId != null ? Number(row.ParentGroupId) : null);
    }
    const next = new Map<number, number>();
    for (const [groupId, ancestorId] of frontier) {
      const campus = campusOfMinistryRoot(ancestorId);
      if (campus) {
        found.set(groupId, campus);
        continue;
      }
      const parent = parentOf.get(ancestorId);
      if (parent) next.set(groupId, parent);
    }
    frontier = next;
  }
  return found;
}

/**
 * The campus of each group row (`Id,CampusId,ParentGroupId`): its Rock campus,
 * else the campus ministry root it sits under, else null.
 */
export async function resolveGroupCampuses(rows: readonly any[]): Promise<Map<number, RunsheetCampusCode | null>> {
  const campuses = new Map<number, RunsheetCampusCode | null>();
  const withoutCampus = new Map<number, any>();
  for (const row of rows) {
    const id = Number(row.Id);
    const campus = campusFromRockId(row.CampusId);
    campuses.set(id, campus);
    if (campus === null) withoutCampus.set(id, row);
  }
  if (withoutCampus.size > 0) {
    for (const [id, campus] of await campusFromAncestry(withoutCampus)) campuses.set(id, campus);
  }
  return campuses;
}
