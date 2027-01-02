/**
 * The draft of one runsheet (runsheet 542): everything typed, picked, dragged or deleted that is not
 * saved yet. Pure functions over the server's plan and the person's changes. Nothing here sends.
 *
 * Stored rows keep their Rock ids. Rows that are only in the draft have negative ids, which become
 * `n<number>` (a new row) or `g<number>` (a new section heading) in a Save.
 */
import type {
  DraftConflict,
  DraftRowRef,
  DraftTarget,
  SaveDraftInput,
  SaveDraftResult,
} from '@/lib/v3/plan/draft/types';
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { anchorOrAbove, arrange, movedByOthers, rowAbove } from '@/lib/v3/plan/draft/place';
import { canonicalFieldKey, fieldValuesEqual, resolveFieldKind } from '@/lib/v3/plan/fields';
import { SECTION_FIELD_KEY, parseSection, sectionToStored, walkRows, type SectionTiming } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type PlanActivity } from '@/lib/v3/plan/types';
import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { newOpId } from '@/v3/offline/draft';
import type { CachedServicePlan } from '@/v3/offline/types';
import { fieldKey, type FieldEntry } from '@/v3/sync/fieldSync';
import { applyLocalEdits, detailColumnKey, storedValue } from '@/v3/sync/overlay';
import { validateLocalField } from '@/v3/sync/values';
import { retime } from '@/v3/workspace/model';

/** One cell changed: the value it was typed over, and the new value. */
export interface DraftCell {
  itemId: number;
  /** Canonical Rock attribute key. */
  field: string;
  base: string | null;
  value: string;
  /** An older value put back, as saveField's `restoring`. */
  restoring?: true;
  /** The value a Save sent without an answer saying it was not written: Rock may hold it. */
  sent?: string;
}

/** Where a row stands in the draft: directly under `after` (null: at the top). */
export interface DraftPlace {
  id: number;
  after: number | null;
}

/** A section change (runsheet 255): one Undo step, stored whole or not at all. */
export interface DraftGroup {
  /** Negative. Also the id of the heading it makes. */
  id: number;
  fields: DraftCell[];
  insert?: { title: string; section: SectionTiming };
  remove?: { itemId: number; baseFields: Record<string, string> };
}

/** What the person changed. Undo and Redo step through these. */
export interface DraftEdits {
  /** Changed cells of stored rows, by `fieldKey`. */
  cells: Record<string, DraftCell>;
  /** The values of new rows, by their (negative) id. */
  added: Record<string, Record<string, string>>;
  /** New rows, new headings and moved rows, in draft order. */
  placed: DraftPlace[];
  /** Deleted stored rows: their fields as the draft held them when deleted. */
  deleted: Record<string, Record<string, string>>;
  groups: DraftGroup[];
  /** The stored row ids in the order the moves were made over. */
  baseOrder: number[];
}

export interface RunsheetDraft {
  channelId: number;
  /** Names this draft in a Save: kept until every item is stored. */
  saveKey: string;
  /** The next draft row id. Never reused while the saveKey lasts, so a Save finds only its own rows. */
  nextId: number;
  edits: DraftEdits;
  /** The last copy seen of each changed stored row, to send again one that someone else deleted. */
  seen: Record<string, Record<string, string>>;
  past: DraftEdits[];
  future: DraftEdits[];
  /** The `step` name of the last change: the next change with the same name joins it. */
  step?: string;
  /** Conflicts the server answered with, which name who saved. */
  reported: DraftConflict[];
  /** What the last Save did not store, by target. */
  errors: Record<string, string>;
  /**
   * How often each cell and place was stored under this saveKey, by target: what is set after that is
   * a new change, not the earlier one sent again.
   */
  editNumbers: Record<string, number>;
  /** Cells and places a Save sent that no answer has spoken for. */
  unanswered: string[];
  /** `loadedAt` of the newest plan the draft has stood on. */
  planAt: string;
}

/** One value written into one cell of a stored or new row. */
export interface DraftWrite {
  id: number;
  field: string;
  value: string;
  restoring?: boolean;
}

export type DraftOp =
  | ({ kind: 'set' } & DraftWrite)
  /** Many cells of many activities as one change (issue 671): a block that is cleared, cut, formatted or pasted. */
  | { kind: 'cells'; writes: readonly DraftWrite[] }
  /** The new row takes `draft.nextId`. */
  | { kind: 'add'; after: number | null; values: Record<string, string> }
  | { kind: 'move'; id: number; after: number | null }
  | { kind: 'delete'; id: number }
  /** Several rows as one change (runsheet 756), each as its own 'delete'. */
  | { kind: 'delete-rows'; ids: readonly number[] }
  | { kind: 'restore'; id: number }
  | {
      kind: 'section';
      /** `base`: the value this was chosen over, where the person saw one. Without it, what the plan holds now. */
      fields: Array<{ id: number; field: string; value: string; base?: string | null }>;
      insert?: { beforeId: number | null; title: string; section: SectionTiming };
      remove?: { id: number };
    };

export type ConflictPick = 'mine' | 'theirs';

export interface DraftRowMark {
  isNew?: true;
  deleted?: true;
  /** Places moved among the stored rows: negative is up. */
  moved?: number;
  review?: true;
  notSaved?: string;
}

export type DraftCellMark = 'changed' | 'review' | 'notSaved';

/** A plan as the model reads it: a ServicePlan, or the copy kept on the device. */
type Plan = CachedServicePlan;

/** Rock's song value for music with no song picked. A new row of the draft holds it; the plan shows it as no song. */
export const UNPICKED_SONG = '0';

const HISTORY_LIMIT = 200;
const NOT_SAVED = 'Not saved';

const idsOf = (plan: Plan) => plan.activities.map((a) => a.id);

function emptyEdits(baseOrder: number[]): DraftEdits {
  return { cells: {}, added: {}, placed: [], deleted: {}, groups: [], baseOrder };
}

export function createDraft(plan: Plan, saveKey: string = newOpId()): RunsheetDraft {
  return {
    channelId: plan.channelId,
    saveKey,
    nextId: -1,
    edits: emptyEdits(idsOf(plan)),
    seen: {},
    past: [],
    future: [],
    reported: [],
    errors: {},
    editNumbers: {},
    unanswered: [],
    planAt: plan.loadedAt,
  };
}

function sameValue(plan: Plan, field: string, a: string | null | undefined, b: string | null | undefined): boolean {
  const kind = resolveFieldKind(field, plan.columns);
  return kind ? fieldValuesEqual(kind, a, b) : (a ?? '') === (b ?? '');
}

function currentValue(plan: Plan, row: PlanActivity, field: string): string {
  return storedValue(row, field, detailColumnKey(plan.columns));
}

/** Every editable value a row holds, as the server compares a row that is being deleted. */
export function fieldsOf(plan: Plan, row: PlanActivity): Record<string, string> {
  const keys = [TITLE_FIELD_KEY, DURATION_FIELD_KEY, SONG_FIELD_KEY, ...plan.columns.map((c) => c.key), ...(row.section ? [SECTION_FIELD_KEY] : [])];
  const all = new Set([...keys, ...Object.keys(row.fields)]);
  return Object.fromEntries([...all].filter((key) => !isRestrictedPreacherNoteField(key)).map((key) => [key, currentValue(plan, row, key)]));
}

const isHeading = (edits: DraftEdits, id: number) => edits.groups.some((g) => g.id === id && g.insert);
const isDraftRow = (edits: DraftEdits, id: number) => Object.hasOwn(edits.added, id) || isHeading(edits, id);

const groupRemovals = (edits: DraftEdits) => edits.groups.flatMap((g) => (g.remove ? [g.remove.itemId] : []));

/**
 * The groups without what they do to `ids`; a group left with nothing to do goes. A group whose own new heading is
 * one of them no longer makes it, and keeps what it does to other rows.
 */
function groupsWithout(groups: readonly DraftGroup[], ids: ReadonlySet<number>): DraftGroup[] {
  return groups.flatMap((group): DraftGroup[] => {
    const fields = group.fields.filter((c) => !ids.has(c.itemId));
    const { remove: held, insert: made, ...rest } = group;
    const remove = held && !ids.has(held.itemId) ? held : undefined;
    const insert = ids.has(group.id) ? undefined : made;
    return fields.length > 0 || insert || remove ? [{ ...rest, fields, ...(insert ? { insert } : {}), ...(remove ? { remove } : {}) }] : [];
  });
}

/** The groups a Save sends: one whose every row is deleted has nothing to write, and waits for a Restore. */
function liveGroups(edits: DraftEdits): DraftGroup[] {
  const gone = removedIds(edits);
  return edits.groups.filter((g) => g.insert || g.remove || g.fields.some((c) => !gone.has(c.itemId)));
}
const removedIds = (edits: DraftEdits) => new Set([...Object.keys(edits.deleted).map(Number), ...groupRemovals(edits)]);

/** Every row of the draft in the order it shows, deleted rows included. */
function orderOf(plan: Plan, edits: DraftEdits): number[] {
  const ids = idsOf(plan);
  const stored = new Set(ids);
  const places = edits.placed.filter((p) => (p.id > 0 ? stored.has(p.id) : isDraftRow(edits, p.id)));
  return arrange<number>(
    ids,
    places.map((p) => [p.id, p.after] as const),
    () => true,
  );
}

/** The stored rows that stay: the heaviest run that is still in the plan's order. */
function unmoved(order: readonly number[], at: ReadonlyMap<number, number>, moving: ReadonlySet<number>): Set<number> {
  const rows = order.filter((id) => at.has(id));
  if (rows.every((id, i) => i === 0 || at.get(rows[i - 1])! < at.get(id)!)) return new Set(rows);
  // Length first; among runs as long, the one holding more rows the person did not move.
  const weight = (id: number) => (moving.has(id) ? 10_000 : 10_001);
  const total: number[] = [];
  const prev: number[] = [];
  let best = 0;
  rows.forEach((id, i) => {
    total[i] = weight(id);
    prev[i] = -1;
    for (let j = 0; j < i; j += 1) {
      if (at.get(rows[j])! < at.get(id)! && total[j] + weight(id) > total[i]) {
        total[i] = total[j] + weight(id);
        prev[i] = j;
      }
    }
    if (total[i] > total[best]) best = i;
  });
  const kept = new Set<number>();
  for (let i = best; i >= 0; i = prev[i]) kept.add(rows[i]);
  return kept;
}

/**
 * The places that turn the plan's order into `order`: a row moved there and back has none. Moves of
 * rows the plan no longer has are kept, so Review can still ask about them.
 */
function placesFor(plan: Plan, edits: DraftEdits, order: readonly number[], moving?: number): DraftPlace[] {
  const at = new Map(plan.activities.map((a, i) => [a.id, i]));
  const movedNow = new Set(edits.placed.filter((p) => p.id > 0).map((p) => p.id));
  if (moving !== undefined) movedNow.add(moving);
  const kept = unmoved(order, at, movedNow);
  const places = order.flatMap((id, i) => (kept.has(id) ? [] : [{ id, after: i > 0 ? order[i - 1] : null }]));
  return [...places, ...edits.placed.filter((p) => p.id > 0 && !at.has(p.id))];
}

/** A cell against the value the plan holds now: null when nothing is left to save. */
function settleCell(plan: Plan, cell: DraftCell, current: string, newer: boolean): DraftCell | null {
  // Rock holds what an unanswered Save sent: that was this person's own write, not someone else's.
  const arrived = cell.sent !== undefined && sameValue(plan, cell.field, current, cell.sent);
  // Typed back after a Save with no answer: the plan already held here does not show whether it arrived.
  const unsure =
    !newer && !arrived && cell.sent !== undefined && !sameValue(plan, cell.field, cell.value, cell.sent) && sameValue(plan, cell.field, cell.value, cell.base);
  if (!unsure && sameValue(plan, cell.field, current, cell.value)) return null;
  if (!arrived) return cell;
  const { sent: _sent, ...rest } = cell;
  return { ...rest, base: current };
}

/**
 * The changes against a plan: what Rock already holds is dropped, and places are walked again.
 * `newer`: the plan was read after the one the draft stood on.
 */
function tidy(plan: Plan, edits: DraftEdits, newer = false): DraftEdits {
  const rows = new Map(plan.activities.map((a) => [a.id, a]));
  // Deleted here and already gone: nothing is left to do for that row.
  const goneBoth = new Set(Object.keys(edits.deleted).map(Number).filter((id) => !rows.has(id)));

  const cells: Record<string, DraftCell> = {};
  // Keys last: a key held beside a song change stays also when the row holds it now, as the song takes it away.
  const keysLast = Object.entries(edits.cells).sort(([, a], [, b]) => Number(a.field === SONG_KEYS_FIELD_KEY) - Number(b.field === SONG_KEYS_FIELD_KEY));
  for (const [key, cell] of keysLast) {
    if (goneBoth.has(cell.itemId)) continue;
    const row = rows.get(cell.itemId);
    const withSong = cell.field === SONG_KEYS_FIELD_KEY && cells[fieldKey(cell.itemId, SONG_FIELD_KEY)] !== undefined;
    const kept = row && !withSong ? settleCell(plan, cell, currentValue(plan, row, cell.field), newer) : cell;
    if (kept) cells[key] = kept;
  }

  const groups = edits.groups.flatMap((group): DraftGroup[] => {
    let differs = false;
    const fields = group.fields.map((cell) => {
      const row = rows.get(cell.itemId);
      const kept = row ? settleCell(plan, cell, currentValue(plan, row, cell.field), newer) : cell;
      differs ||= kept !== null;
      return kept ?? cell;
    });
    const remove = group.remove && rows.has(group.remove.itemId) ? group.remove : undefined;
    if (!group.insert && !remove && !differs) return [];
    const { remove: _remove, ...rest } = group;
    return [{ ...rest, fields, ...(remove ? { remove } : {}) }];
  });

  const deleted = Object.fromEntries(Object.entries(edits.deleted).filter(([id]) => !goneBoth.has(Number(id))));
  const next: DraftEdits = { ...edits, cells, groups, deleted };

  const present = new Set(rows.keys());
  next.placed = edits.placed
    .filter((p) => !goneBoth.has(p.id) && (p.id > 0 || isDraftRow(next, p.id)))
    .map((p) => {
      const { after } = p;
      if (after === null || present.has(after) || isDraftRow(next, after)) return p;
      return { ...p, after: anchorOrAbove(after, present, edits.baseOrder) ?? null };
    });
  next.placed = placesFor(plan, next, orderOf(plan, next));
  return next;
}

/**
 * `tidy`, unless the plan is older than what the draft has stood on (a cached copy): what such a
 * plan holds proves nothing about what is left to save.
 */
function settled(plan: Plan, draft: RunsheetDraft, edits: DraftEdits): DraftEdits {
  return plan.loadedAt < draft.planAt ? edits : tidy(plan, edits);
}

/** Takes a row's changes out of the draft. A draft row goes without a trace. */
function withoutRow(plan: Plan, edits: DraftEdits, id: number): DraftEdits {
  const added = { ...edits.added };
  delete added[id];
  const deleted = { ...edits.deleted };
  delete deleted[id];
  const next: DraftEdits = {
    ...edits,
    added,
    deleted,
    cells: Object.fromEntries(Object.entries(edits.cells).filter(([, cell]) => cell.itemId !== id)),
    groups: groupsWithout(edits.groups, new Set([id])),
  };
  next.placed = edits.placed.filter((p) => p.id !== id);
  if (id < 0) {
    // What stood under it stands under what it stood under.
    const gone = edits.placed.find((p) => p.id === id);
    next.placed = next.placed.map((p) => (p.after === id ? { ...p, after: gone?.after ?? null } : p));
    return next;
  }
  // A stored row goes back to where the plan has it.
  const ids = idsOf(plan);
  const at = ids.indexOf(id);
  let order = orderOf(plan, edits).filter((one) => one !== id);
  if (at >= 0) order = orderWith(order, id, ids.slice(0, at).reverse().find((one) => order.includes(one)) ?? null);
  next.placed = placesFor(plan, next, order);
  return next;
}

function cleanValues(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values)
      .map(([field, value]) => [canonicalFieldKey(field), value] as const)
      .filter(([field, value]) => !isRestrictedPreacherNoteField(field) && (value !== '' || field === TITLE_FIELD_KEY)),
  );
}

/**
 * A new row's values after one change. A cell the person emptied stays as '', so that a Save can say
 * so for a row an earlier send already made. Duration and song are always sent, so they are dropped.
 */
function newRowValues(held: Record<string, string>, field: string, value: string): Record<string, string> {
  const next = { ...held, [field]: value };
  // A key typed for the song before does not move to the new one.
  if (field === SONG_FIELD_KEY && (held[field] ?? '') !== value) delete next[SONG_KEYS_FIELD_KEY];
  const neverFilled = value === '' && held[field] === undefined;
  if (field !== TITLE_FIELD_KEY && (neverFilled || (value === '' && (field === DURATION_FIELD_KEY || field === SONG_FIELD_KEY)))) delete next[field];
  return next;
}

/** The server takes "music, no song picked" for a stored row only as an older value put back. */
const asUnpicked = (field: string, value: string) => (field === SONG_FIELD_KEY && value === UNPICKED_SONG ? { restoring: true as const } : {});

/** Puts `id` into the draft order directly under `after` (null: the top; a row not there: the end). */
function orderWith(order: readonly number[], id: number, after: number | null): number[] {
  const rest = order.filter((one) => one !== id);
  const index = after === null ? -1 : rest.indexOf(after);
  const at = after === null ? 0 : index < 0 ? rest.length : index + 1;
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** The new value of one cell of a stored row, or null when it is back to what it was. */
function nextCell(plan: Plan, existing: DraftCell | undefined, row: PlanActivity | undefined, itemId: number, field: string, value: string, restoring?: boolean): DraftCell | null | undefined {
  if (!existing && !row) return undefined;
  const base = existing ? existing.base : currentValue(plan, row!, field);
  const sent = existing?.sent;
  if (sameValue(plan, field, value, base) && (sent === undefined || sameValue(plan, field, sent, value))) return null;
  return { itemId, field, base, value, ...(restoring ? { restoring: true as const } : {}), ...(sent === undefined ? {} : { sent }) };
}

/** Whether the row is a section heading as the draft has it. */
function isSectionRow(edits: DraftEdits, id: number, row: PlanActivity | undefined): boolean {
  const held =
    edits.groups.flatMap((g) => g.fields).find((c) => c.itemId === id && c.field === SECTION_FIELD_KEY)?.value ??
    edits.cells[fieldKey(id, SECTION_FIELD_KEY)]?.value ??
    edits.added[id]?.[SECTION_FIELD_KEY];
  if (held !== undefined) return parseSection(held) !== undefined;
  return row?.section !== undefined;
}

/**
 * The edits after writing `writes` in order, unchanged when none applies. One pass: the rows are indexed once and
 * the changed cells and new rows are copied once, so the time grows with the writes and not with their square.
 */
function setValues(plan: Plan, edits: DraftEdits, writes: readonly DraftWrite[]): DraftEdits {
  const rows = new Map(plan.activities.map((a) => [a.id, a]));
  const removed = removedIds(edits);
  let next = edits;
  let cells: DraftEdits['cells'] | undefined;
  let added: DraftEdits['added'] | undefined;
  /** This call's own copy of the edits, its cells or new rows: made at the first write into them. */
  const ownCells = () => {
    if (!cells) next = { ...next, cells: (cells = { ...next.cells }) };
    return cells;
  };
  const ownAdded = () => {
    if (!added) next = { ...next, added: (added = { ...next.added }) };
    return added;
  };

  for (const { id, value, restoring, field: typed } of writes) {
    const field = canonicalFieldKey(typed);
    if (isRestrictedPreacherNoteField(field) || removed.has(id)) continue;
    // A heading takes no time: a cell, a paste or a step of Undo never puts minutes on one.
    if (field === DURATION_FIELD_KEY && value !== '0' && isSectionRow(next, id, rows.get(id))) continue;

    if (isHeading(next, id)) {
      const section = field === SECTION_FIELD_KEY ? parseSection(value) : undefined;
      if (field !== TITLE_FIELD_KEY && !section) continue;
      const patch = section ? { section } : { title: value };
      next = { ...next, groups: next.groups.map((g) => (g.id === id && g.insert ? { ...g, insert: { ...g.insert, ...patch } } : g)) };
      continue;
    }
    // A cell a section group writes stays part of that group, also on a new row: the group writes last.
    if (next.groups.some((g) => g.fields.some((c) => c.itemId === id && c.field === field))) {
      const groups = next.groups.map((g) => ({ ...g, fields: g.fields.map((c) => (c.itemId === id && c.field === field ? { ...c, value } : c)) }));
      next = { ...next, groups };
      continue;
    }
    if (id < 0) {
      if (Object.hasOwn(next.added, id)) ownAdded()[id] = newRowValues(next.added[id], field, value);
      continue;
    }
    const key = fieldKey(id, field);
    const row = rows.get(id);
    const held = next.cells[key];
    let cell = nextCell(plan, held, row, id, field, value, restoring);
    if (cell === undefined) continue;
    // Also the key the row had: named beside a new song, it is what keeps the server from clearing it.
    if (cell === null && field === SONG_KEYS_FIELD_KEY && next.cells[fieldKey(id, SONG_FIELD_KEY)]) {
      cell = { itemId: id, field, base: held ? held.base : currentValue(plan, row!, field), value };
    }
    if (cell) ownCells()[key] = cell;
    else if (key in next.cells) delete ownCells()[key];
    // A key set for the song before does not move to the new one.
    const keys = fieldKey(id, SONG_KEYS_FIELD_KEY);
    if (field === SONG_FIELD_KEY && keys in next.cells && !sameValue(plan, field, value, held ? held.value : row && currentValue(plan, row, field))) {
      delete ownCells()[keys];
    }
  }
  return next;
}

function sectionChange(plan: Plan, edits: DraftEdits, id: number, op: Extract<DraftOp, { kind: 'section' }>): DraftEdits {
  let next = edits;
  const group: DraftGroup = { id, fields: [] };
  for (const change of op.fields) {
    const field = canonicalFieldKey(change.field);
    // Held by an earlier group, or the heading of one: changed there.
    if (isHeading(next, change.id) || next.groups.some((g) => g.fields.some((c) => c.itemId === change.id && c.field === field))) {
      next = setValues(plan, next, [{ id: change.id, field, value: change.value }]);
    } else if (change.id < 0) {
      if (!Object.hasOwn(next.added, change.id)) continue;
      const { [field]: held, ...others } = next.added[change.id];
      // An emptied box of a new row would be refused at Save, where a heading shows no box: the change says what it holds.
      const refused = held !== undefined && validateLocalField(field, held) !== null;
      if (refused) next = { ...next, added: { ...next.added, [change.id]: others } };
      group.fields.push({ itemId: change.id, field, base: refused ? null : (held ?? null), value: change.value });
    } else {
      const key = fieldKey(change.id, field);
      const existing = next.cells[key];
      const row = plan.activities.find((a) => a.id === change.id);
      if (!existing && !row) continue;
      const base = existing ? existing.base : change.base !== undefined ? change.base : currentValue(plan, row!, field);
      group.fields.push({ itemId: change.id, field, base, value: change.value });
      const cells = { ...next.cells };
      delete cells[key];
      next = { ...next, cells };
    }
  }
  if (op.remove) {
    const removeId = op.remove.id;
    if (removeId < 0) next = withoutRow(plan, next, removeId);
    else {
      const row = plan.activities.find((a) => a.id === removeId);
      if (row) group.remove = { itemId: removeId, baseFields: fieldsOf(plan, row) };
    }
  }
  if (op.insert) group.insert = { title: op.insert.title, section: op.insert.section };
  if (group.fields.length === 0 && !group.insert && !group.remove) return next;

  const order = orderOf(plan, next);
  next = { ...next, groups: [...next.groups, group] };
  if (op.insert) {
    const before = op.insert.beforeId === null ? -1 : order.indexOf(op.insert.beforeId);
    const at = before < 0 ? order.length : before;
    next = { ...next, placed: placesFor(plan, next, [...order.slice(0, at), id, ...order.slice(at)]) };
  }
  return next;
}

/** The edits with one row deleted, unchanged when it cannot be. A new row goes without a trace. */
function deleteRow(plan: Plan, edits: DraftEdits, id: number): DraftEdits {
  if (id < 0) return isDraftRow(edits, id) ? withoutRow(plan, edits, id) : edits;
  const row = plan.activities.find((a) => a.id === id);
  if (!row || removedIds(edits).has(id)) return edits;
  return { ...edits, deleted: { ...edits.deleted, [id]: fieldsOf(plan, row) } };
}

/** The edits after one change, unchanged when the change does not apply. */
function reduce(plan: Plan, draft: RunsheetDraft, op: DraftOp): DraftEdits {
  const { edits } = draft;
  switch (op.kind) {
    case 'set':
      return setValues(plan, edits, [op]);
    case 'cells':
      return setValues(plan, edits, op.writes);
    case 'add': {
      const id = draft.nextId;
      const next = { ...edits, added: { ...edits.added, [id]: cleanValues(op.values) } };
      return { ...next, placed: placesFor(plan, next, orderWith(orderOf(plan, edits), id, op.after)) };
    }
    case 'move': {
      const order = orderOf(plan, edits);
      if (!order.includes(op.id) || op.after === op.id || removedIds(edits).has(op.id)) return edits;
      return { ...edits, placed: placesFor(plan, edits, orderWith(order, op.id, op.after), op.id > 0 ? op.id : undefined) };
    }
    case 'delete':
      return deleteRow(plan, edits, op.id);
    case 'delete-rows':
      return op.ids.reduce((next, id) => deleteRow(plan, next, id), edits);
    case 'restore': {
      const deleted = { ...edits.deleted };
      delete deleted[op.id];
      return { ...edits, deleted, groups: edits.groups.filter((g) => g.remove?.itemId !== op.id) };
    }
    case 'section':
      return sectionChange(plan, edits, draft.nextId, op);
  }
}

/** The stored rows an edit set touches. */
function touchedIds(edits: DraftEdits): Set<number> {
  return new Set(
    [...Object.values(edits.cells).map((c) => c.itemId), ...edits.groups.flatMap((g) => g.fields.map((c) => c.itemId)), ...edits.placed.map((p) => p.id), ...removedIds(edits)].filter((id) => id > 0),
  );
}

/** `seen` with the latest copy of every touched row the plan has. */
function seenWith(plan: Plan, seen: RunsheetDraft['seen'], edits: DraftEdits): RunsheetDraft['seen'] {
  const touched = touchedIds(edits);
  const next = { ...seen };
  for (const row of plan.activities) {
    // With its link to the day's other services and its music mark, which the plan's fields leave out and no one is asked about.
    if (touched.has(row.id)) {
      next[row.id] = {
        ...fieldsOf(plan, row),
        ...(row.siblingKey ? { [SIBLINGKEY_ATTRIBUTE_KEY]: row.siblingKey } : {}),
        ...(row.unpickedMusic ? { [SONG_FIELD_KEY]: UNPICKED_SONG } : {}),
      };
    }
  }
  return next;
}

const equalEdits = (a: DraftEdits, b: DraftEdits) => JSON.stringify(a) === JSON.stringify(b);

/** The change a target key names, as text. */
function changeAt(edits: DraftEdits, key: string): string | undefined {
  const [kind, ref, field] = key.split('|');
  const draftId = -Number(ref.slice(1));
  const id = Number(ref);
  const change =
    kind === 'field'
      ? edits.cells[fieldKey(id, field)]
      : kind === 'row'
        ? edits.added[draftId]
        : kind === 'group'
          ? edits.groups.find((g) => g.id === draftId)
          : kind === 'move'
            ? edits.placed.find((p) => p.id === id)?.id
            : edits.deleted[id];
  return change === undefined ? undefined : JSON.stringify(change);
}

function storedOnceMore(numbers: Record<string, number>, targets: readonly string[]): Record<string, number> {
  const next = { ...numbers };
  for (const target of targets) next[target] = (next[target] ?? 0) + 1;
  return next;
}

/** Whether this plan holds the value an unanswered Save sent for a cell. */
function planShowsSent(plan: Plan, edits: DraftEdits, target: string): boolean {
  const [kind, id, field] = target.split('|');
  if (kind !== 'field') return false;
  const cell = edits.cells[fieldKey(Number(id), field)];
  const row = plan.activities.find((a) => a.id === Number(id));
  return cell?.sent !== undefined && row !== undefined && sameValue(plan, field, currentValue(plan, row, field), cell.sent);
}

/** "Not saved" stays on what has not been touched since. */
function keptErrors(draft: RunsheetDraft, edits: DraftEdits): Record<string, string> {
  return Object.fromEntries(Object.entries(draft.errors).filter(([key]) => changeAt(draft.edits, key) === changeAt(edits, key)));
}

/** One Undo step from the draft's edits to `edits`. */
function commit(plan: Plan, draft: RunsheetDraft, edits: DraftEdits, step?: string): RunsheetDraft {
  if (equalEdits(edits, draft.edits)) return draft;
  let past = draft.past;
  let joined = step;
  if (step === undefined || step !== draft.step) past = [...past, draft.edits].slice(-HISTORY_LIMIT);
  // Typed back within one step: that step did nothing.
  else if (past.length > 0 && equalEdits(edits, past[past.length - 1])) {
    past = past.slice(0, -1);
    joined = undefined;
  }
  return { ...draft, edits, past, future: [], step: joined, errors: keptErrors(draft, edits), seen: seenWith(plan, draft.seen, edits) };
}

/** Records one change. `step` names a run of changes that Undo takes back together. */
export function applyDraft(plan: Plan, draft: RunsheetDraft, op: DraftOp, { step }: { step?: string } = {}): RunsheetDraft {
  const reduced = reduce(plan, draft, op);
  if (reduced === draft.edits) return draft;
  const next = commit(plan, draft, settled(plan, draft, reduced), step);
  const takesId = op.kind === 'add' || (op.kind === 'section' && next.edits.groups.some((g) => g.id === draft.nextId));
  return next !== draft && takesId ? { ...next, nextId: draft.nextId - 1 } : next;
}

/** Drops the whole draft, or one row's changes. Undo brings them back. */
export function dropDraft(plan: Plan, draft: RunsheetDraft, id?: number): RunsheetDraft {
  const edits = id === undefined ? emptyEdits(idsOf(plan)) : settled(plan, draft, withoutRow(plan, draft.edits, id));
  return commit(plan, { ...draft, step: undefined }, edits);
}

/** Undo and Redo step over what was typed, not over what an unanswered Save may have left in Rock. */
function carrySent(from: DraftEdits, to: DraftEdits): DraftEdits {
  const cells = { ...to.cells };
  for (const [key, cell] of Object.entries(from.cells)) {
    if (cell.sent === undefined) continue;
    // Not in that step: there the cell still held what it had been.
    cells[key] = { ...(cells[key] ?? { ...cell, value: cell.base ?? '' }), sent: cell.sent };
  }
  return { ...to, cells };
}

export function undoDraft(plan: Plan, draft: RunsheetDraft): RunsheetDraft {
  const previous = draft.past[draft.past.length - 1];
  if (!previous) return draft;
  const edits = settled(plan, draft, carrySent(draft.edits, previous));
  return { ...draft, edits, past: draft.past.slice(0, -1), future: [...draft.future, draft.edits], step: undefined, errors: keptErrors(draft, edits) };
}

export function redoDraft(plan: Plan, draft: RunsheetDraft): RunsheetDraft {
  const next = draft.future[draft.future.length - 1];
  if (!next) return draft;
  const edits = settled(plan, draft, carrySent(draft.edits, next));
  return { ...draft, edits, past: [...draft.past, draft.edits], future: draft.future.slice(0, -1), step: undefined, errors: keptErrors(draft, edits) };
}

/**
 * Drops what was changed since `mark`, the draft as it was then (Escape in an open cell, runsheet 542). Undo and
 * Redo stand as they did, and nothing is left to redo of what was dropped.
 */
export function revertDraft(plan: Plan, draft: RunsheetDraft, mark: RunsheetDraft): RunsheetDraft {
  // Another saveKey: a Save has stored everything since, so there is nothing of this cell left to drop.
  if (draft.edits === mark.edits || draft.saveKey !== mark.saveKey) return draft;
  const edits = settled(plan, draft, carrySent(draft.edits, mark.edits));
  return { ...draft, edits, past: mark.past, future: mark.future, step: undefined, errors: keptErrors(draft, edits) };
}

/** The number of changes, as the bar says it. */
export function draftCount(draft: RunsheetDraft): number {
  const { edits } = draft;
  const gone = removedIds(edits);
  const byGroup = new Set(groupRemovals(edits));
  return (
    Object.values(edits.cells).filter((c) => !gone.has(c.itemId)).length +
    Object.keys(edits.added).length +
    edits.placed.filter((p) => p.id > 0 && !gone.has(p.id)).length +
    Object.keys(edits.deleted).filter((id) => !byGroup.has(Number(id))).length +
    liveGroups(edits).length
  );
}

// ---- what the screens show ------------------------------------------------------------------

/** Every value the draft holds, as [row id, field, value]. A new row's link to the day's other services is not one. */
function valuesOf(edits: DraftEdits): Array<readonly [number, string, string]> {
  return [
    ...Object.values(edits.cells).map((c) => [c.itemId, c.field, c.value] as const),
    ...Object.entries(edits.added).flatMap(([id, values]) => Object.entries(values).flatMap(([field, value]) => (field === SIBLINGKEY_ATTRIBUTE_KEY ? [] : [[Number(id), field, value] as const]))),
    ...edits.groups.flatMap((g) => [
      ...g.fields.map((c) => [c.itemId, c.field, c.value] as const),
      ...(g.insert
        ? [
            [g.id, TITLE_FIELD_KEY, g.insert.title] as const,
            [g.id, SECTION_FIELD_KEY, sectionToStored(g.insert.section)] as const,
          ]
        : []),
    ]),
  ];
}

/** A row with nothing in it yet, with the plan's people and team-note columns. */
export function blankRow(plan: Plan, id: number): PlanActivity {
  const detailKey = detailColumnKey(plan.columns);
  return {
    id,
    order: 0,
    title: '',
    titleText: '',
    durationMinutes: 0,
    plannedStartMinutes: 0,
    plannedEndMinutes: 0,
    songItemId: null,
    detail: '',
    people: plan.columns.filter((c) => c.kind === 'person').map((c) => ({ key: c.key, label: c.name, names: [] })),
    teamNotes: plan.columns.filter((c) => c.kind === 'richText' && c.key !== detailKey).map((c) => ({ key: c.key, label: c.name, value: '' })),
    fields: {},
  };
}

/** The rows of `order` with the draft's values laid over them. */
function composeRows(plan: Plan, edits: DraftEdits, order: readonly number[]): PlanActivity[] {
  const byId = new Map(plan.activities.map((a) => [a.id, a]));
  const rows = order.map((id) => {
    const siblingKey = edits.added[id]?.[SIBLINGKEY_ATTRIBUTE_KEY];
    return byId.get(id) ?? { ...blankRow(plan, id), ...(siblingKey ? { siblingKey } : {}) };
  });
  const shown = new Map(rows.map((row) => [row.id, row]));
  const entries = new Map<string, FieldEntry>();
  const own = new Map<number, Record<string, string>>();
  for (const [itemId, field, value] of valuesOf(edits)) {
    const row = shown.get(itemId);
    if (!row) continue;
    const key = fieldKey(itemId, field);
    // A value that fails a check keeps the last good one for the times.
    const lastValid = validateLocalField(field, value) === null ? undefined : currentValue(plan, row, field);
    entries.set(key, { key, itemId, field, value, lastValid, base: null, loaded: '', state: 'local' });
    own.set(itemId, { ...own.get(itemId), [field]: itemId < 0 && field === SONG_FIELD_KEY && value === UNPICKED_SONG ? '' : value });
  }
  return applyLocalEdits(rows, { entries, lastSavedAt: null, online: true }, plan).map((row) => {
    const values = own.get(row.id);
    if (!values) return row;
    // A song change takes the stored key with it, unless the draft names a key of its own.
    const song = values[SONG_FIELD_KEY];
    const loaded = byId.get(row.id);
    const cleared =
      song !== undefined && values[SONG_KEYS_FIELD_KEY] === undefined && loaded?.fields[SONG_KEYS_FIELD_KEY] !== undefined &&
      !sameValue(plan, SONG_FIELD_KEY, currentValue(plan, loaded, SONG_FIELD_KEY), song);
    const fields = { ...row.fields, ...values, ...(cleared ? { [SONG_KEYS_FIELD_KEY]: '' } : {}) };
    const keys = fields[SONG_KEYS_FIELD_KEY];
    if (keys === undefined) return { ...row, fields };
    const { songKeys: _loaded, ...rest } = row;
    return { ...rest, ...(keys ? { songKeys: keys } : {}), fields };
  });
}

/** Times walked over the rows that stay. A deleted row keeps the times it had. */
function timedPlan<P extends Plan>(plan: P, rows: PlanActivity[], gone: ReadonlySet<number>): P {
  const live = retime(
    rows.filter((row) => !gone.has(row.id)),
    plan.serviceStartMinutes,
  );
  const byId = new Map(live.map((row) => [row.id, row]));
  return {
    ...plan,
    activities: rows.map((row) => byId.get(row.id) ?? row),
    plannedEndMinutes: walkRows(live, plan.serviceStartMinutes).plannedEndMinutes,
  };
}

/** The plan as the person sees it with the draft on it. Deleted rows stay in their place. */
export function draftPlan<P extends Plan>(plan: P, draft: RunsheetDraft): P {
  if (draftCount(draft) === 0) return plan;
  return timedPlan(plan, composeRows(plan, draft.edits, orderOf(plan, draft.edits)), removedIds(draft.edits));
}

/** What the server would refuse, in row order: Save goes to the first. */
export function draftErrors(plan: Plan, draft: RunsheetDraft): Array<{ id: number; field: string; error: string }> {
  const gone = removedIds(draft.edits);
  const values = valuesOf(draft.edits);
  // A new row needs a title even when none was typed.
  for (const [id, own] of Object.entries(draft.edits.added)) if (own[TITLE_FIELD_KEY] === undefined) values.push([Number(id), TITLE_FIELD_KEY, '']);
  const order = orderOf(plan, draft.edits);
  return values
    .flatMap(([id, field, value]) => {
      const error = gone.has(id) ? null : validateLocalField(field, value);
      return error ? [{ id, field, error }] : [];
    })
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

// ---- someone else's changes -----------------------------------------------------------------

/** One question per row and kind, and per cell for values. */
export function conflictKey(conflict: DraftConflict): string {
  return [conflict.kind, conflict.itemId, conflict.kind === 'value' ? conflict.field : ''].join('|');
}

const groupTarget = (group: DraftGroup): DraftTarget => ({ kind: 'group', groupId: `g${-group.id}` });

function changedSince(plan: Plan, row: PlanActivity, baseFields: Record<string, string>) {
  const keys = new Set([...Object.keys(baseFields), ...Object.keys(fieldsOf(plan, row))]);
  return [...keys].flatMap((field) => {
    const base = baseFields[field] ?? '';
    const theirs = currentValue(plan, row, field);
    return sameValue(plan, field, base, theirs) ? [] : [{ field, base, theirs }];
  });
}

/** What the plan itself shows someone else to have changed under the draft. */
function planConflicts(plan: Plan, edits: DraftEdits): Map<string, DraftConflict> {
  const rows = new Map(plan.activities.map((a) => [a.id, a]));
  const ids = idsOf(plan);
  const gone = removedIds(edits);
  const found = new Map<string, DraftConflict>();
  const add = (conflict: DraftConflict) => {
    if (!found.has(conflictKey(conflict))) found.set(conflictKey(conflict), conflict);
  };
  const cell = (target: DraftTarget, one: DraftCell) => {
    if (one.itemId < 0 || gone.has(one.itemId)) return;
    const row = rows.get(one.itemId);
    if (!row) return add({ kind: 'deleted', target, itemId: one.itemId, by: null });
    const theirs = currentValue(plan, row, one.field);
    if (sameValue(plan, one.field, theirs, one.value) || sameValue(plan, one.field, theirs, one.base)) return;
    add({ kind: 'value', target, itemId: one.itemId, field: one.field, yours: one.value, theirs, by: null });
  };
  for (const one of Object.values(edits.cells)) cell({ kind: 'field', itemId: one.itemId, field: one.field }, one);
  for (const group of edits.groups) for (const one of group.fields) cell(groupTarget(group), one);

  const moved = new Set(edits.placed.filter((p) => p.id > 0).map((p) => p.id));
  for (const place of edits.placed) {
    const { id } = place;
    if (id < 0 || gone.has(id)) continue;
    const target: DraftTarget = { kind: 'move', itemId: id };
    if (!rows.has(id)) add({ kind: 'deleted', target, itemId: id, by: null });
    else if (movedByOthers(ids, edits.baseOrder, id, moved)) {
      add({
        kind: 'moved',
        target,
        itemId: id,
        yoursAfterItemId: place.after === null ? null : refOf(edits, place.after),
        theirsAfterItemId: rowAbove(ids, id, (other) => edits.baseOrder.includes(other)),
        by: null,
      });
    }
  }

  const removal = (target: DraftTarget, itemId: number, baseFields: Record<string, string>) => {
    const row = rows.get(itemId);
    const changes = row ? changedSince(plan, row, baseFields) : [];
    if (changes.length > 0) add({ kind: 'changed', target, itemId, changes, by: null });
  };
  for (const [id, baseFields] of Object.entries(edits.deleted)) removal({ kind: 'delete', itemId: Number(id) }, Number(id), baseFields);
  for (const group of edits.groups) if (group.remove) removal(groupTarget(group), group.remove.itemId, group.remove.baseFields);
  return found;
}

/** Whether the draft still holds the change a conflict asks about. */
function stillAsked(edits: DraftEdits, conflict: DraftConflict): boolean {
  const { itemId } = conflict;
  const cells = [...Object.values(edits.cells), ...edits.groups.flatMap((g) => g.fields)];
  if (conflict.kind === 'value') return cells.some((c) => c.itemId === itemId && c.field === conflict.field);
  if (conflict.kind === 'changed') return removedIds(edits).has(itemId);
  if (conflict.kind === 'moved') return edits.placed.some((p) => p.id === itemId);
  return cells.some((c) => c.itemId === itemId) || edits.placed.some((p) => p.id === itemId);
}

/** Everything to review before the draft can be saved. */
export function draftConflicts(plan: Plan, draft: RunsheetDraft): DraftConflict[] {
  const found = planConflicts(plan, draft.edits);
  for (const reported of draft.reported) {
    if (!stillAsked(draft.edits, reported)) continue;
    const key = conflictKey(reported);
    const own = found.get(key);
    // The server's answer names who saved, and may be newer than the plan here.
    found.set(key, own ? { ...own, by: reported.by } : reported);
  }
  return [...found.values()];
}

/** A value of one cell that another took the place of on the plan. */
export interface TypedOver {
  itemId: number;
  field: string;
  from: string;
  to: string;
}

/** What was typed over a value that has been replaced counts as typed over its replacement, also in Undo. */
export function typedOver(draft: RunsheetDraft, replaced: readonly TypedOver[]): RunsheetDraft {
  const moved = (cell: DraftCell): DraftCell => {
    const found = replaced.find((one) => one.itemId === cell.itemId && one.field === cell.field && one.from === (cell.base ?? ''));
    return found ? { ...cell, base: found.to } : cell;
  };
  const over = (edits: DraftEdits): DraftEdits => ({
    ...edits,
    cells: Object.fromEntries(Object.entries(edits.cells).map(([key, cell]) => [key, moved(cell)])),
    groups: edits.groups.map((group) => ({ ...group, fields: group.fields.map(moved) })),
  });
  return { ...draft, edits: over(draft.edits), past: draft.past.map(over), future: draft.future.map(over) };
}

/** A newer plan from the server, filled in around the draft. */
export function rebaseDraft(plan: Plan, draft: RunsheetDraft): RunsheetDraft {
  if (plan.loadedAt < draft.planAt) return draft;
  // The same read again shows nothing new about an unanswered Save.
  const edits = tidy(plan, draft.edits, plan.loadedAt > draft.planAt);
  const found = planConflicts(plan, edits);
  // The old order is still needed to ask about a row moved two ways, or to put a deleted one back.
  if (![...found.values()].some((c) => c.kind === 'moved' || c.kind === 'deleted')) edits.baseOrder = idsOf(plan);
  // Sent without an answer, and the plan now shows it, or nothing of it is left: it counts as stored.
  const arrived = draft.unanswered.filter((target) => changeAt(edits, target) === undefined || planShowsSent(plan, draft.edits, target));
  return {
    ...draft,
    edits,
    editNumbers: storedOnceMore(draft.editNumbers, arrived),
    unanswered: draft.unanswered.filter((target) => !arrived.includes(target)),
    seen: seenWith(plan, draft.seen, edits),
    reported: draft.reported.filter((c) => found.has(conflictKey(c))),
    step: undefined,
    planAt: plan.loadedAt,
  };
}

/** The person's pick in Review: theirs becomes what the change was made over, or the change goes. */
export function resolveConflict(plan: Plan, draft: RunsheetDraft, conflict: DraftConflict, pick: ConflictPick): RunsheetDraft {
  const { itemId } = conflict;
  const { edits } = draft;
  let next: DraftEdits = edits;
  let nextId = draft.nextId;

  if (conflict.kind === 'value') {
    const { field, theirs } = conflict;
    const matches = (c: DraftCell) => c.itemId === itemId && c.field === field;
    if (pick === 'mine') {
      const over = (c: DraftCell): DraftCell => {
        if (!matches(c)) return c;
        const { sent: _sent, ...rest } = c;
        return { ...rest, base: theirs };
      };
      next = {
        ...edits,
        cells: Object.fromEntries(Object.entries(edits.cells).map(([key, c]) => [key, over(c)])),
        groups: edits.groups.map((g) => ({ ...g, fields: g.fields.map(over) })),
      };
    } else {
      const cells = { ...edits.cells };
      delete cells[fieldKey(itemId, field)];
      // A key set beside a song goes with it.
      if (field === SONG_FIELD_KEY) delete cells[fieldKey(itemId, SONG_KEYS_FIELD_KEY)];
      // A group is stored whole, so leaving its cell out leaves the group out.
      next = { ...edits, cells, groups: edits.groups.filter((g) => !g.fields.some(matches)) };
    }
  } else if (conflict.kind === 'deleted') {
    next = withoutRow(plan, edits, itemId);
    if (pick === 'mine') {
      // Kept by sending it as a new row, with the person's changes, where they had it.
      const own = valuesOf(edits).filter(([id]) => id === itemId);
      const mine = Object.fromEntries(own.map(([, field, value]) => [field, value]));
      const values = cleanValues({ ...draft.seen[itemId], ...mine });
      // The key seen belongs to the song seen.
      const newSongNow = mine[SONG_FIELD_KEY] !== undefined && mine[SONG_FIELD_KEY] !== (draft.seen[itemId]?.[SONG_FIELD_KEY] ?? '');
      if (newSongNow && mine[SONG_KEYS_FIELD_KEY] === undefined) delete values[SONG_KEYS_FIELD_KEY];
      const present = new Set([...idsOf(plan), ...Object.keys(next.added).map(Number)]);
      const place = edits.placed.find((p) => p.id === itemId);
      const index = edits.baseOrder.indexOf(itemId);
      const above = place ? place.after : index > 0 ? edits.baseOrder[index - 1] : null;
      const after = above === null || present.has(above) ? above : (anchorOrAbove(above, present, edits.baseOrder) ?? null);
      const order = orderOf(plan, next);
      next = { ...next, added: { ...next.added, [nextId]: values } };
      next.placed = placesFor(plan, next, orderWith(order, nextId, after));
      nextId -= 1;
    }
  } else if (conflict.kind === 'changed') {
    if (pick === 'theirs') {
      const deleted = { ...edits.deleted };
      delete deleted[itemId];
      next = { ...edits, deleted, groups: edits.groups.filter((g) => g.remove?.itemId !== itemId) };
    } else {
      const theirs = Object.fromEntries(conflict.changes.map((c) => [c.field, c.theirs]));
      next = {
        ...edits,
        deleted: edits.deleted[itemId] ? { ...edits.deleted, [itemId]: { ...edits.deleted[itemId], ...theirs } } : edits.deleted,
        groups: edits.groups.map((g) =>
          g.remove?.itemId === itemId ? { ...g, remove: { itemId, baseFields: { ...g.remove.baseFields, ...theirs } } } : g,
        ),
      };
    }
  } else if (pick === 'theirs') {
    next = { ...edits, placed: edits.placed.filter((p) => p.id !== itemId) };
  } else {
    // Only this row takes their place as its start, so another row moved two ways is still asked about.
    next = {
      ...edits,
      baseOrder: arrange<number>(edits.baseOrder, [[itemId, conflict.theirsAfterItemId]], () => true),
    };
  }

  const key = conflictKey(conflict);
  const reported = draft.reported.filter((c) => conflictKey(c) !== key);
  return { ...commit(plan, { ...draft, step: undefined }, settled(plan, draft, next)), reported, nextId };
}

// ---- marks ----------------------------------------------------------------------------------

const targetKey = (target: DraftTarget): string => {
  if (target.kind === 'row') return `row|${target.clientId}`;
  if (target.kind === 'group') return `group|${target.groupId}`;
  if (target.kind === 'field') return `field|${target.itemId}|${target.field}`;
  return `${target.kind}|${target.itemId}`;
};

export function draftRowMarks(plan: Plan, draft: RunsheetDraft): Map<number, DraftRowMark> {
  const { edits, errors } = draft;
  const marks = new Map<number, DraftRowMark>();
  const mark = (id: number, patch: DraftRowMark) => marks.set(id, { ...marks.get(id), ...patch });
  const gone = removedIds(edits);
  for (const id of Object.keys(edits.added).map(Number)) {
    mark(id, { isNew: true });
    const error = errors[`row|n${-id}`];
    if (error) mark(id, { notSaved: error });
  }
  for (const group of edits.groups) {
    const error = errors[`group|g${-group.id}`];
    if (group.insert) mark(group.id, { isNew: true, ...(error ? { notSaved: error } : {}) });
    // The whole change was put back: every row it was to write says so, the converted one and its songs too.
    if (error) for (const cell of group.fields) mark(cell.itemId, { notSaved: error });
  }
  for (const id of gone) {
    mark(id, { deleted: true });
    if (errors[`delete|${id}`]) mark(id, { notSaved: errors[`delete|${id}`] });
  }
  const before = idsOf(plan);
  const after = orderOf(plan, edits).filter((id) => id > 0);
  for (const { id } of edits.placed) {
    if (id < 0 || gone.has(id) || !before.includes(id)) continue;
    mark(id, { moved: after.indexOf(id) - before.indexOf(id) });
    if (errors[`move|${id}`]) mark(id, { notSaved: errors[`move|${id}`] });
  }
  for (const conflict of draftConflicts(plan, draft)) mark(conflict.itemId, { review: true });
  return marks;
}

/** Marks of changed cells of stored rows, by `fieldKey`. A new row has none. */
export function draftCellMarks(plan: Plan, draft: RunsheetDraft): Map<string, DraftCellMark> {
  const marks = new Map<string, DraftCellMark>();
  const gone = removedIds(draft.edits);
  for (const c of [...Object.values(draft.edits.cells), ...draft.edits.groups.flatMap((g) => g.fields)]) {
    if (c.itemId < 0 || gone.has(c.itemId)) continue;
    const notSaved = draft.errors[`field|${c.itemId}|${c.field}`];
    marks.set(fieldKey(c.itemId, c.field), notSaved ? 'notSaved' : 'changed');
  }
  for (const conflict of draftConflicts(plan, draft)) {
    if (conflict.kind === 'value') marks.set(fieldKey(conflict.itemId, conflict.field), 'review');
  }
  return marks;
}

// ---- the Save -------------------------------------------------------------------------------

function refOf(edits: DraftEdits, id: number): DraftRowRef {
  if (id > 0) return id;
  return Object.hasOwn(edits.added, id) ? `n${-id}` : `g${-id}`;
}

/** The one request of this draft, or null when there is nothing to send. */
export function toSaveInput(plan: Plan, draft: RunsheetDraft): SaveDraftInput | null {
  const { edits } = draft;
  const gone = removedIds(edits);
  const byGroup = new Set(groupRemovals(edits));
  const live = orderOf(plan, edits).filter((id) => !gone.has(id));
  const above = (id: number) => {
    const at = live.indexOf(id);
    return at > 0 ? refOf(edits, live[at - 1]) : null;
  };
  // A heading is made above the next activity of the draft, not above another new heading.
  const below = (id: number) => {
    const next = live.slice(live.indexOf(id) + 1).find((one) => !isHeading(edits, one));
    return next === undefined ? null : refOf(edits, next);
  };
  // Typed back after a Save with no answer: Rock may hold what was sent, so that is what is replaced.
  const baseOf = (c: DraftCell) => (c.sent !== undefined && sameValue(plan, c.field, c.value, c.base) ? c.sent : c.base);

  // Set again after being stored: a new change to the server, not the earlier one sent again.
  const editOf = (target: DraftTarget) => {
    const number = draft.editNumbers[targetKey(target)];
    return number ? { edit: number } : {};
  };

  const songIdFor = (itemId: number): number | null => {
    const changedSong = edits.cells[fieldKey(itemId, SONG_FIELD_KEY)];
    if (changedSong !== undefined) {
      const id = Number(changedSong.value);
      return Number.isSafeInteger(id) && id > 0 ? id : null;
    }
    const loaded = plan.activities.find((one) => one.id === itemId)?.songItemId;
    return typeof loaded === 'number' && Number.isSafeInteger(loaded) && loaded > 0 ? loaded : null;
  };

  const fields = Object.values(edits.cells)
    .filter((c) => !gone.has(c.itemId))
    .map((c) => ({
      itemId: c.itemId,
      field: c.field,
      baseValue: baseOf(c),
      value: c.value,
      ...(c.field === SONG_KEYS_FIELD_KEY ? { songItemId: songIdFor(c.itemId) } : {}),
      ...(c.restoring ? { restoring: true } : {}),
      ...editOf({ kind: 'field', itemId: c.itemId, field: c.field }),
    }));
  const newRows = live
    .filter((id) => Object.hasOwn(edits.added, id))
    .map((id) => {
      const { [TITLE_FIELD_KEY]: title = '', [DURATION_FIELD_KEY]: duration = '', [SONG_FIELD_KEY]: song = '', ...attributeValues } = edits.added[id];
      return {
        clientId: `n${-id}`,
        afterItemId: above(id),
        title,
        durationMinutes: Number(duration) || 0,
        songItemId: song ? Number(song) : null,
        attributeValues,
      };
    });
  const groups = liveGroups(edits).map((g) => ({
    groupId: `g${-g.id}`,
    fields: g.fields
      .filter((c) => !gone.has(c.itemId))
      .map((c) => ({ itemId: refOf(edits, c.itemId), field: c.field, baseValue: baseOf(c), value: c.value })),
    ...(g.insert ? { insert: { ...g.insert, afterItemId: above(g.id), beforeItemId: below(g.id) } } : {}),
    ...(g.remove ? { remove: g.remove } : {}),
  }));
  const moves = edits.placed
    .filter((p) => p.id > 0 && live.includes(p.id))
    .map((p) => ({ itemId: p.id, afterItemId: above(p.id), ...editOf({ kind: 'move', itemId: p.id }) }));
  const deletes = Object.entries(edits.deleted)
    .filter(([id]) => !byGroup.has(Number(id)))
    .map(([id, baseFields]) => ({ itemId: Number(id), baseFields }));

  if (fields.length + newRows.length + groups.length + moves.length + deletes.length === 0) return null;
  return { channelId: draft.channelId, saveKey: draft.saveKey, baseOrder: edits.baseOrder, fields, newRows, groups, moves, deletes };
}

/** The draft as it stands while a Save is on its way: every value in it may reach Rock. */
export function markSent(draft: RunsheetDraft): RunsheetDraft {
  const sent = (c: DraftCell): DraftCell => ({ ...c, sent: c.value });
  const gone = removedIds(draft.edits);
  const targets = [
    ...Object.values(draft.edits.cells)
      .filter((c) => !gone.has(c.itemId))
      .map((c) => targetKey({ kind: 'field', itemId: c.itemId, field: c.field })),
    ...draft.edits.placed.filter((p) => p.id > 0 && !gone.has(p.id)).map((p) => targetKey({ kind: 'move', itemId: p.id })),
  ];
  return {
    ...draft,
    unanswered: [...new Set([...draft.unanswered, ...targets])],
    edits: {
      ...draft.edits,
      cells: Object.fromEntries(Object.entries(draft.edits.cells).map(([key, c]) => [key, sent(c)])),
      groups: draft.edits.groups.map((g) => ({ ...g, fields: g.fields.map(sent) })),
    },
  };
}

/**
 * A heading an earlier send made and the review asks about is a made row from here on. The rest its
 * group was to do goes on as ordinary changes, so a pick settles it and nothing is stuck.
 */
function headingsAsRows(edits: DraftEdits, conflicts: readonly DraftConflict[]): DraftEdits {
  let next = edits;
  for (const { id, insert, fields, remove } of edits.groups) {
    if (!insert || !conflicts.some((c) => c.target.kind === 'row' && c.target.clientId === `g${-id}`)) continue;
    const added: DraftEdits['added'] = { ...next.added, [id]: { [TITLE_FIELD_KEY]: insert.title, [SECTION_FIELD_KEY]: sectionToStored(insert.section) } };
    const cells = { ...next.cells };
    for (const cell of fields) {
      if (cell.itemId < 0) added[cell.itemId] = { ...added[cell.itemId], [cell.field]: cell.value };
      else cells[fieldKey(cell.itemId, cell.field)] = cell;
    }
    const deleted = remove ? { ...next.deleted, [remove.itemId]: remove.baseFields } : next.deleted;
    next = { ...next, added, cells, deleted, groups: next.groups.filter((g) => g.id !== id) };
  }
  return next;
}

/**
 * Takes the server's answer: what is stored leaves the draft and joins the plan, rows that were made
 * go on under their real ids, and the rest stays. `draft` is the one the request was built from.
 */
export function takeAnswer<P extends Plan>(plan: P, draft: RunsheetDraft, result: SaveDraftResult): { plan: P; draft: RunsheetDraft } {
  if (result.status === 'failed') {
    const errors = result.target ? { [targetKey(result.target)]: result.error } : {};
    return { plan, draft: { ...draft, errors } };
  }
  const edits = headingsAsRows(draft.edits, result.conflicts);
  const states = new Map(result.items.map((item) => [targetKey(item.target), item]));
  const stored = (target: DraftTarget) => states.get(targetKey(target))?.state === 'stored';
  // A review names every row an earlier send made, also one that send may not have filled.
  const review = result.status === 'review';
  /** Draft row id to the id Rock gave it. */
  const made = new Map<number, number>(
    Object.entries(result.newIds)
      .map(([ref, id]) => [-Number(ref.slice(1)), id] as const)
      // A heading not said to be stored stays with its group, to be sent again whole.
      .filter(([draftId]) => isDraftRow(edits, draftId) && !(review && isHeading(edits, draftId) && !stored({ kind: 'group', groupId: `g${-draftId}` }))),
  );
  const real = (id: number) => made.get(id) ?? id;
  /** Made rows whose content no answer vouches for: all of it stays in the draft. */
  const unfilled = new Set([...made.keys()].filter((id) => review && !isHeading(edits, id) && !stored({ kind: 'row', clientId: `n${-id}` })));

  const storedCells = Object.entries(edits.cells).filter(([, c]) => stored({ kind: 'field', itemId: c.itemId, field: c.field }));
  const storedGroups = edits.groups.filter((g) => made.has(g.id) || stored(groupTarget(g)));
  const storedDeletes = new Set(Object.keys(edits.deleted).map(Number).filter((id) => stored({ kind: 'delete', itemId: id })));
  const placedNow = (id: number) =>
    id > 0 ? stored({ kind: 'move', itemId: id }) : made.has(id) && stored(isHeading(edits, id) ? { kind: 'group', groupId: `g${-id}` } : { kind: 'row', clientId: `n${-id}` });

  // ---- the plan with what is stored ----
  const theirs = result.conflicts.flatMap((c) => (c.kind === 'value' && c.target.kind === 'row' ? [c] : []));
  const added = Object.fromEntries(
    Object.entries(edits.added)
      .filter(([id]) => made.has(Number(id)))
      .map(([id, values]) => {
        const held = theirs.filter((c) => c.itemId === real(Number(id))).map((c) => [c.field, c.theirs] as const);
        // Only the title is surely on a row that may not have been filled.
        const sure = unfilled.has(Number(id)) ? { [TITLE_FIELD_KEY]: values[TITLE_FIELD_KEY] ?? '' } : values;
        return [id, { ...sure, ...Object.fromEntries(held) }];
      }),
  );
  const done: DraftEdits = { ...emptyEdits(edits.baseOrder), cells: Object.fromEntries(storedCells), added, groups: storedGroups };

  const full = orderOf(plan, edits);
  const unmovedYet = new Set(edits.placed.filter((p) => p.id > 0 && !placedNow(p.id)).map((p) => p.id));
  // A plan read after a lost answer may already have a made row: it is not shown twice.
  const before = idsOf(plan);
  const inPlan = new Set(before);
  const madeAndPlaced = new Set([...made].filter(([draftId]) => placedNow(draftId)).map(([, id]) => id));
  const planIds = before.filter((id) => !madeAndPlaced.has(id));
  const there = new Set([...planIds.filter((id) => !unmovedYet.has(id)), ...full.filter(placedNow)]);
  const places = edits.placed
    .filter((p) => placedNow(p.id))
    .map((p) => {
      const at = full.indexOf(p.id);
      const anchor = full.slice(0, at).reverse().find((id) => there.has(id));
      return [p.id, anchor ?? null] as const;
    });
  // A row that was made and is not in its place yet: Rock has it at the end.
  const unplaced = full.filter((id) => made.has(id) && !placedNow(id) && !inPlan.has(real(id)));
  const removed = new Set([...storedDeletes, ...storedGroups.flatMap((g) => (g.remove ? [g.remove.itemId] : []))]);
  const order = [...arrange<number>(planIds, places, () => true), ...unplaced].filter((id) => !removed.has(id));
  const progressed = made.size > 0 || storedCells.length > 0 || storedGroups.length > 0 || storedDeletes.size > 0 || places.length > 0;
  const rows = composeRows(plan, done, order).map((row) => (made.has(row.id) ? { ...row, id: real(row.id) } : row));
  const nextPlan = progressed ? timedPlan(plan, rows, new Set()) : plan;

  // ---- what is left ----
  const renamed = (c: DraftCell): DraftCell => ({ ...c, itemId: real(c.itemId) });
  const newSong = new Set(storedCells.flatMap(([, c]) => (c.field === SONG_FIELD_KEY ? [c.itemId] : [])));
  const cells = Object.fromEntries(
    Object.entries(edits.cells)
      .filter(([, c]) => !stored({ kind: 'field', itemId: c.itemId, field: c.field }))
      // A key still to be saved goes over the empty one the stored song left.
      .map(([key, c]) => [key, c.field === SONG_KEYS_FIELD_KEY && newSong.has(c.itemId) ? { ...c, base: '' } : c] as const),
  );
  for (const id of unfilled) {
    // Its link to the other services is no field of the row: the send that made the row wrote it.
    for (const [field, value] of Object.entries(edits.added[id])) if (field !== SIBLINGKEY_ATTRIBUTE_KEY) cells[fieldKey(real(id), field)] = { itemId: real(id), field, base: null, value, ...asUnpicked(field, value) };
  }
  // A made row that someone has changed since: each difference is a change of that stored row now.
  for (const c of theirs) cells[fieldKey(c.itemId, c.field)] = { itemId: c.itemId, field: c.field, base: null, value: c.yours, ...asUnpicked(c.field, c.yours) };
  const left: DraftEdits = {
    // Nothing is left to do to a row this Save removed.
    cells: Object.fromEntries(Object.entries(cells).filter(([, c]) => !removed.has(c.itemId))),
    added: Object.fromEntries(Object.entries(edits.added).filter(([id]) => !made.has(Number(id)))),
    deleted: Object.fromEntries(Object.entries(edits.deleted).filter(([id]) => !storedDeletes.has(Number(id)))),
    groups: groupsWithout(
      edits.groups.filter((g) => !storedGroups.includes(g)).map((g) => ({ ...g, fields: g.fields.map(renamed) })),
      removed,
    ),
    placed: edits.placed
      .filter((p) => !placedNow(p.id) && !removed.has(p.id))
      .map((p) => ({ id: real(p.id), after: p.after === null ? null : real(p.after) })),
    baseOrder: edits.baseOrder.map(real),
  };
  const remaining = settled(nextPlan, draft, left);
  if (progressed) remaining.baseOrder = idsOf(nextPlan);

  const errors: Record<string, string> = {};
  if (result.status === 'partial') {
    for (const [key, item] of states) {
      if (item.state === 'stored') continue;
      const ref = item.target.kind === 'row' ? item.target.clientId : item.target.kind === 'group' ? item.target.groupId : undefined;
      // A made row or heading goes on as a row to be put in its place: the mark goes there.
      const madeAs = ref === undefined ? undefined : made.get(-Number(ref.slice(1)));
      errors[madeAs === undefined ? key : `move|${madeAs}`] = item.error ?? NOT_SAVED;
    }
  }
  const reported = result.conflicts.map((c): DraftConflict => (c.kind === 'value' && c.target.kind === 'row' ? { ...c, target: { kind: 'field', itemId: c.itemId, field: c.field } } : c));
  const storedNow = result.items
    .filter((item) => item.state === 'stored' && (item.target.kind === 'field' || item.target.kind === 'move'))
    .map((item) => targetKey(item.target));
  // From an earlier send with no answer, not part of this one.
  const earlier = draft.unanswered.filter((target) => !states.has(target));
  const vanished = earlier.filter((target) => changeAt(remaining, target) === undefined);
  const next: RunsheetDraft = {
    ...draft,
    editNumbers: storedOnceMore(draft.editNumbers, [...storedNow, ...vanished]),
    unanswered: earlier.filter((target) => !vanished.includes(target)),
    edits: remaining,
    seen: seenWith(nextPlan, draft.seen, remaining),
    // A stored change is undone from the version history, not from the draft.
    past: progressed ? [] : draft.past,
    future: progressed ? [] : draft.future,
    step: undefined,
    reported,
    errors,
  };
  if (draftCount(next) === 0) return { plan: nextPlan, draft: createDraft(nextPlan) };
  return { plan: nextPlan, draft: next };
}
