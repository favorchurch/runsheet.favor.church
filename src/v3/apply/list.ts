import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { htmlToPlainText } from '@/lib/richText';
import { MAX_APPLY_CHANGES, type ApplyChange } from '@/lib/v3/apply/types';
import { fieldValuesEqual } from '@/lib/v3/plan/fields';
import { parseSection, SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { TITLE_FIELD_KEY, type ActivitySnapshot, type PlanFieldKind } from '@/lib/v3/plan/types';

/** One change this person saved in this visit, as the sheet lists it. */
export interface ListedChange {
  /** `itemId:field`, or `itemId:` for a delete: also the id the apply actions know it by. */
  key: string;
  itemId: number;
  /** Canonical field key; '' for a delete. */
  field: string;
  kind: PlanFieldKind | 'delete';
  /** The first old value and the last new one. */
  before: string;
  after: string;
  /** The activity's name when the change was saved; for a delete, the name the other services know. */
  title: string;
  siblingKey?: string;
  /** A delete of a section heading. */
  section?: true;
  /** A delete of an activity renamed first: the name each service that took the rename now knows it by. */
  renamed?: ReadonlyMap<number, string>;
  /** Services this change is finished with, after a part failure: applied there, or left unticked. */
  done: ReadonlySet<number>;
  /** The value an apply gave each service that took it. Kept when the field is saved again. */
  took: ReadonlyMap<number, string>;
  /** Changes on every save, so a sheet never takes off a value saved after it was read. */
  version: number;
  /** A rename of this activity that left the list while a service still holds the old name: matching needs it. */
  unwrittenRename?: ListedChange;
}

export interface SavedValue {
  itemId: number;
  field: string;
  kind: PlanFieldKind;
  before: string;
  after: string;
  title: string;
}

interface Removed {
  itemId: number;
  edits: ListedChange[];
  /** A restore got no answer: the delete left the list, the edits are still owed if it went through. */
  unsure?: boolean;
}

/**
 * The confirmed changes of one visit to one service. Only the caller knows a save was confirmed:
 * nothing pending, failed or in conflict is ever given to it.
 */
export function createChangeList() {
  const changes = new Map<string, ListedChange>();
  /** Activities added or duplicated in this visit: the other services do not have them. */
  const added = new Set<number>();
  /** Those of them the Copy rows sentence counts: made or edited since the list was last cleared. */
  const counted = new Set<number>();
  let removed = new WeakMap<ActivitySnapshot, Removed>();
  /** Deleted activities that were added in this visit: still not listed when brought back, dismiss or not. */
  const removedAdds = new WeakSet<ActivitySnapshot>();
  let version = 0;

  return {
    rows: (): ListedChange[] => [...changes.values()],
    get: (key: string) => changes.get(key),
    addedCount: () => counted.size,

    saved({ itemId, field, kind, before, after, title }: SavedValue) {
      if (added.has(itemId)) {
        counted.add(itemId);
        return;
      }
      const key = `${itemId}:${field}`;
      const prev = changes.get(key);
      const unwritten = [...changes.values()].find((change) => change.itemId === itemId && change.unwrittenRename)?.unwrittenRename;
      // Renamed again after its rename left unwritten: the services still hold what that one started from.
      const held = prev ?? (field === TITLE_FIELD_KEY ? unwritten : undefined);
      const from = held ? held.before : before;
      // Put back, by hand or by Undo: nothing is left to apply.
      if (fieldValuesEqual(kind, from, after)) changes.delete(key);
      else {
        changes.set(key, {
          key, itemId, field, kind, before: from, after, title, done: new Set(), took: held?.took ?? new Map(), version: ++version,
          unwrittenRename: field === TITLE_FIELD_KEY ? undefined : unwritten,
        });
      }
    },

    made(itemId: number) {
      added.add(itemId);
      counted.add(itemId);
    },

    /** `title` names the activity when the snapshot does not. */
    deleted(itemId: number, snapshot: ActivitySnapshot, title: string) {
      if (added.has(itemId)) {
        added.delete(itemId);
        counted.delete(itemId);
        removedAdds.add(snapshot);
        return;
      }
      const edits = [...changes.values()].filter((change) => change.itemId === itemId);
      for (const edit of edits) changes.delete(edit.key);
      const rename = edits.find((edit) => edit.field === TITLE_FIELD_KEY) ?? edits.find((edit) => edit.unwrittenRename)?.unwrittenRename;
      const key = `${itemId}:`;
      changes.set(key, {
        key,
        itemId,
        field: '',
        kind: 'delete',
        before: '',
        after: '',
        title: htmlToPlainText(rename ? rename.before : snapshot.title || title),
        siblingKey: snapshot.attributeValues[SIBLINGKEY_ATTRIBUTE_KEY] || undefined,
        ...(parseSection(snapshot.attributeValues[SECTION_FIELD_KEY]) ? { section: true as const } : {}),
        renamed: rename ? new Map([...rename.took].map(([id, value]) => [id, htmlToPlainText(value)])) : undefined,
        done: new Set(),
        took: new Map(),
        version: ++version,
      });
      removed.set(snapshot, { itemId, edits });
    },

    /** An undone delete: the activity is back under `itemId`, with what was saved on it before. */
    restored(snapshot: ActivitySnapshot, itemId: number) {
      if (removedAdds.delete(snapshot)) {
        added.add(itemId);
        counted.add(itemId);
        return;
      }
      const was = removed.get(snapshot);
      if (!was) return;
      removed.delete(snapshot);
      // Already applied: the delete is not on the list, and neither is anything from before it.
      if (!changes.delete(`${was.itemId}:`) && !was.unsure) return;
      for (const edit of was.edits) {
        const key = `${itemId}:${edit.field}`;
        changes.set(key, { ...edit, key, itemId, version: ++version });
      }
    },

    /** A restore that may have gone through: a delete is never offered for an activity that may be back. */
    restoreUnsure(snapshot: ActivitySnapshot) {
      const was = removed.get(snapshot);
      if (was && changes.delete(`${was.itemId}:`)) was.unsure = true;
    },

    /** Dismiss: the next save starts a new list. */
    clear() {
      changes.clear();
      counted.clear();
      removed = new WeakMap();
    },

    /**
     * After an apply of `rows`: each leaves the list unless `left` names services it still has to reach.
     * `took` names the services that now hold it. A row saved again since the sheet read it stays as it
     * now is, but for what they hold.
     */
    applied(
      rows: readonly ListedChange[],
      left: ReadonlyMap<string, ReadonlySet<number>>,
      targetIds: readonly number[],
      took: ReadonlyMap<string, ReadonlySet<number>> = new Map(),
    ) {
      const renamesOff: ListedChange[] = [];
      for (const row of rows) {
        const current = changes.get(row.key);
        if (!current) continue;
        const given = new Map(current.took);
        for (const id of took.get(row.key) ?? []) given.set(id, row.after);
        const wanted = left.get(row.key);
        if (current.version !== row.version) changes.set(row.key, { ...current, took: given });
        else if (wanted?.size) changes.set(row.key, { ...current, took: given, done: new Set(targetIds.filter((id) => !wanted.has(id))) });
        else {
          changes.delete(row.key);
          if (row.field === TITLE_FIELD_KEY) renamesOff.push({ ...current, took: given });
        }
      }
      for (const rename of renamesOff) {
        for (const [key, change] of changes) if (change.itemId === rename.itemId) changes.set(key, { ...change, unwrittenRename: rename });
      }
      if (left.size === 0) counted.clear();
    },
  };
}

/** A listed change as the apply actions take it for one service: what it was last given is its old value. */
export function toApplyChange(row: ListedChange, targetId: number): ApplyChange {
  if (row.kind !== 'delete') {
    return { id: row.key, kind: 'field', itemId: row.itemId, field: row.field, before: row.took.get(targetId) ?? row.before, after: row.after };
  }
  const title = row.renamed?.get(targetId) ?? row.title;
  return {
    id: row.key,
    kind: 'delete',
    itemId: row.itemId,
    title,
    ...(row.siblingKey ? { siblingKey: row.siblingKey } : {}),
    ...(row.section ? { section: row.section } : {}),
  };
}

/**
 * What a call for one service carries: the changes it still wants, and each rename or section change it
 * never took, which matching needs to find the row under its old name and kind even when that change is
 * not being written.
 */
export function changesFor(rows: readonly ListedChange[], targetId: number): ApplyChange[] {
  const matchedOn = (row: ListedChange) => row.field === TITLE_FIELD_KEY || row.field === SECTION_FIELD_KEY;
  const wanted = rows.filter((row) => !row.done.has(targetId) || (matchedOn(row) && !row.took.has(targetId)));
  const listed = new Set(wanted.map((row) => row.key));
  const offList = new Map<string, ListedChange>();
  for (const { unwrittenRename: rename } of wanted) {
    if (rename && !listed.has(rename.key) && !rename.took.has(targetId)) offList.set(rename.key, rename);
  }
  return [...wanted, ...offList.values()].map((row) => toApplyChange(row, targetId));
}

/** At most one call's worth each, an activity's changes kept together because matching reads them together. */
export function chunkChanges(changes: readonly ApplyChange[], limit = MAX_APPLY_CHANGES): ApplyChange[][] {
  const byItem = new Map<number, ApplyChange[]>();
  for (const change of changes) byItem.set(change.itemId, [...(byItem.get(change.itemId) ?? []), change]);
  const chunks: ApplyChange[][] = [];
  for (const group of byItem.values()) {
    const last = chunks[chunks.length - 1];
    if (last && last.length + group.length <= limit) last.push(...group);
    else chunks.push([...group]);
  }
  return chunks;
}
