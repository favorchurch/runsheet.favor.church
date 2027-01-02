/**
 * Undo and Redo of "Copy rows from another service" (issue 543, M8). They take back exactly what the server said the
 * copy wrote, the rows it added and each value it replaced, and leave what was changed since, naming it. In Cards,
 * and from the copy's own message, it is stored at once. In the Table it is a change of the draft (issue 542).
 */
import { fieldValuesEqual, resolveFieldKind } from '@/lib/v3/plan/fields';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type ActivityActionResult,
  type ActivitySnapshot,
  type DeleteActivityResult,
  type PlanActivity,
  type SaveFieldResult,
  type ServicePlan,
} from '@/lib/v3/plan/types';
import type { CopyFromApplyResult, CopyFromPreview } from '@/v3/actions/copyFrom';
import type { PlanFieldValue } from '@/v3/actions/fieldModel';
import { newOpId } from '@/v3/offline/draft';
import { fieldName } from '@/v3/sync/fieldCells';
import { reportActionError } from '@/v3/recovery/appUpdate';
import { detailColumnKey, storedValue } from '@/v3/sync/overlay';
import { fieldsOf, UNPICKED_SONG, type DraftOp } from './model';

/** The server calls a step needs: the plain ones, so nothing here joins "apply to the day's other services". */
export interface CopyUndoClient {
  /** The runsheet as Rock holds it now, or null when it cannot be read. */
  read: () => Promise<ServicePlan | null>;
  save: (input: { itemId: number; field: string; value: string; baseValue: string; restoring: true }) => Promise<SaveFieldResult>;
  /** `baseFields`: the row as it was read. One changed since then stays, and the answer is a 'conflict'. */
  remove: (itemId: number, baseFields: Record<string, string>) => Promise<DeleteActivityResult>;
  restore: (input: { snapshot: ActivitySnapshot; requestKey: string }) => Promise<ActivityActionResult>;
}

/** The Table's draft. */
export interface CopyTable {
  /** Whether it is still what is on screen: a step may have had to wait. */
  open: () => boolean;
  /** Every row of the draft in its order, deleted ones too. */
  rows: () => PlanActivity[];
  deleted: (id: number) => boolean;
  /** A row the draft added has its Rock id once it is saved, and one brought back since has a new one. */
  resolve: (id: number) => number;
  /** Whether the draft takes no change at all now: another tab holds it, or a Save is running. */
  busy: () => boolean;
  /** One change; those of one `step` are one Undo of the draft. Null when not applied, else the id of a row added. */
  apply: (op: DraftOp, step: string) => number | null;
}

interface Cell {
  itemId: number;
  key: string;
  /** Rock's stored value before the copy and after it: what an at-once write puts back. */
  before: string;
  now: string;
  /** The two as the runsheet shows them (a person by name, no length as 0): what is compared, and what the draft takes. */
  was: string;
  is: string;
}

type Values = Record<string, string>;

/** What a copy wrote, with the rows of the preview it was made from. */
export type CopyReceipt = Pick<CopyFromApplyResult, 'addedItemIds' | 'updatedRows'> & { planned: CopyFromPreview['rows'] };

export interface CopyState {
  /** The rows the copy added that are in the runsheet. */
  added: number[];
  /** The replaced values that still stand, and those Undo has put back. */
  fields: Cell[];
  reverted: Cell[];
  /** The rows Undo took out, in the order taken: Rock's snapshot, and each field as the runsheet showed it. */
  removed: Array<{ id: number; snapshot: ActivitySnapshot; values: Values; requestKey: string }>;
  /** The fields of each row the copy was to add: the measure of "changed since" for an added row. */
  arriving: PlanFieldValue[][];
  /** When Rock was read after the copy or its last at-once Undo or Redo, or null if it was not: a plan on screen from before then is out of date. */
  seen: Promise<string | null>;
}

export interface CopyWalk {
  /** As the shared undo reads it: applied, nothing of it can be applied any more, or try again. */
  result: true | 'changed' | 'later';
  /** What was left because it was changed since. */
  left: string[];
  error?: string;
}

const keysOf = (plan: Pick<ServicePlan, 'columns'>) => [TITLE_FIELD_KEY, DURATION_FIELD_KEY, SONG_FIELD_KEY, SONG_KEYS_FIELD_KEY, SECTION_FIELD_KEY, ...plan.columns.map((column) => column.key)];

function valuesOf(plan: Pick<ServicePlan, 'columns'>, row: PlanActivity): Values {
  const detailKey = detailColumnKey(plan.columns);
  return Object.fromEntries(keysOf(plan).map((key) => [key, storedValue(row, key, detailKey)]));
}

const valueOf = (plan: Pick<ServicePlan, 'columns'>, row: PlanActivity, key: string) => storedValue(row, key, detailColumnKey(plan.columns));

/** Rock's "0" in a song field: music, with no song picked. The runsheet shows none. */
const unpicked = (key: string, value: string) => key === SONG_FIELD_KEY && value === '0';

/** Two forms of a field that read the same: a length to the second, rich text however it is encoded, "0" as no song. */
function same(plan: Pick<ServicePlan, 'columns'>, key: string, a: string, b: string): boolean {
  const read = (value: string) => (unpicked(key, value) ? '' : value);
  return fieldValuesEqual(resolveFieldKind(key, plan.columns) ?? 'richText', read(a), read(b));
}

/** Whether a row still reads, in every field, as one of those the copy was to add. */
function asArrived(plan: Pick<ServicePlan, 'columns'>, row: PlanActivity, arriving: CopyState['arriving']): boolean {
  return arriving.some((fields) => keysOf(plan).every((key) => same(plan, key, valueOf(plan, row, key), fields.find((field) => field.key === key)?.raw ?? '')));
}

/** When Rock was read, by a read asked for now. */
export const readStamp = (client: CopyUndoClient) =>
  client
    .read()
    .then((plan) => plan?.loadedAt ?? null)
    .catch((error) => {
      reportActionError(error);
      return null;
    });

const titleOf = (row: PlanActivity | undefined) => row?.titleText || 'Untitled activity';
const cellWords = (plan: Pick<ServicePlan, 'columns'>, row: PlanActivity | undefined, key: string) => `${titleOf(row)} (${fieldName(plan.columns, key)})`;
/**
 * A set time is checked against the lengths, so it is written after them. A heading takes no length, so one that
 * becomes an activity again does so first. A song key is written after its song, which clears it.
 */
const inOrder = (cells: readonly Cell[], way: 'undo' | 'redo') => {
  const rank = (cell: Cell) => (cell.key === SONG_KEYS_FIELD_KEY ? 0.5 : cell.key !== SECTION_FIELD_KEY ? 0 : (way === 'undo' ? cell.was : cell.is) ? 1 : -1);
  return [...cells].sort((a, b) => rank(a) - rank(b));
};
const without = <T,>(list: readonly T[], item: T) => list.filter((one) => one !== item);
/** Something was taken back, or there was nothing left to take. */
const walked = (done: number, left: string[]): CopyWalk => ({ result: done > 0 || left.length === 0 ? true : 'changed', left });
const later = (left: string[], error?: string): CopyWalk => ({ result: 'later', left, error });
/** What a step says when the draft took no change of it. */
const DRAFT_BUSY = 'The Table cannot take changes right now. Try again.';
/** A refusal that sending again would only repeat. */
const FINAL = new Set(['rejected', 'invalid', 'not-found']);

/** Starts keeping what a copy wrote. */
export function createCopyState(receipt: CopyReceipt, client: CopyUndoClient): CopyState {
  return {
    added: [...receipt.addedItemIds],
    fields: receipt.updatedRows.flatMap(({ itemId, fields }) => {
      // The preview the copy was made from holds both values as the runsheet showed them.
      const shown = receipt.planned.find((row) => row.targetId === itemId)?.updates;
      return fields.map((field) => {
        const cell = shown?.find((update) => update.field.key === field.key);
        return { itemId, ...field, was: cell?.base.raw ?? field.before, is: cell?.field.raw ?? field.now };
      });
    }),
    reverted: [],
    removed: [],
    arriving: receipt.planned.filter((row) => row.targetId === undefined).map((row) => row.addFields),
    seen: readStamp(client),
  };
}

/** Writes each cell back, or again, only where Rock still holds what it is taken from. */
async function writeCells(
  plan: ServicePlan,
  client: CopyUndoClient,
  cells: readonly Cell[],
  way: 'undo' | 'redo',
  left: string[],
  moved: (cell: Cell) => void,
  resolve: (id: number) => number,
): Promise<{ done: number; stopped?: string }> {
  let done = 0;
  /** Rows whose song this step wrote: that cleared their key, whatever the plan read before shows. */
  const newSong = new Set<number>();
  /** Rows whose song was left as someone changed it: their key belongs to that song and is left too. */
  const songLeft = new Set<number>();
  for (const cell of inOrder(cells, way)) {
    const [from, to] = way === 'undo' ? [cell.is, cell.was] : [cell.was, cell.is];
    const [held, stored] = way === 'undo' ? [cell.now, cell.before] : [cell.before, cell.now];
    const itemId = resolve(cell.itemId);
    const row = plan.activities.find((one) => one.id === itemId);
    const cleared = cell.key === SONG_KEYS_FIELD_KEY && newSong.has(itemId);
    const value = cleared ? '' : row && valueOf(plan, row, cell.key);
    if (value !== undefined && same(plan, cell.key, value, to)) {
      if (cleared) moved(cell);
      continue;
    }
    if (value === undefined || (!cleared && !same(plan, cell.key, value, from)) || (cell.key === SONG_KEYS_FIELD_KEY && songLeft.has(itemId))) {
      if (cell.key === SONG_FIELD_KEY) songLeft.add(itemId);
      left.push(cellWords(plan, row, cell.key));
      continue;
    }
    const result = await client.save({
      itemId,
      field: cell.key,
      // Rock takes no empty length back: none is 0.
      value: cell.key === DURATION_FIELD_KEY && !stored ? '0' : stored,
      // Rock compares with what it stores, so "music, no song yet" is named as such.
      baseValue: value === '' && unpicked(cell.key, held) ? held : value,
      restoring: true,
    });
    if (result.status === 'saved') {
      done += 1;
      moved(cell);
      if (cell.key === SONG_FIELD_KEY) newSong.add(itemId);
    } else if (result.status === 'conflict' || FINAL.has(result.reason)) {
      if (cell.key === SONG_FIELD_KEY) songLeft.add(itemId);
      left.push(cellWords(plan, row, cell.key));
    } else return { done, stopped: result.error };
  }
  return { done };
}

/** `resolve` finds a row that was deleted and brought back since: Rock gave it a new id. */
export async function undoAtOnce(state: CopyState, client: CopyUndoClient, resolve: (id: number) => number): Promise<CopyWalk> {
  let plan = await client.read();
  const left: string[] = [];
  if (!plan) return later(left, 'Could not read this service.');
  let done = 0;
  // The lowest first, so that Redo, going back, finds the row each one stood under.
  for (const known of [...state.added].reverse()) {
    const id = resolve(known);
    // Read again after a removal: those take long enough for someone to edit the next row.
    if (done > 0) plan = await client.read();
    if (!plan) return later(left, 'Could not read this service.');
    const row = plan.activities.find((one) => one.id === id);
    if (row && !asArrived(plan, row, state.arriving)) {
      left.push(titleOf(row));
      continue;
    }
    if (row) {
      const result = await client.remove(id, fieldsOf(plan, row));
      // Someone saved it after it was read.
      if (result.status === 'failed' && result.reason === 'conflict') {
        left.push(titleOf(row));
        continue;
      }
      if (result.status !== 'saved') return later(left, result.error);
      state.removed.push({ id, snapshot: result.restore, values: valuesOf(plan, row), requestKey: newOpId() });
      done += 1;
    }
    state.added = without(state.added, known);
  }
  const cells = await writeCells(plan, client, state.fields, 'undo', left, (cell) => {
    state.fields = without(state.fields, cell);
    state.reverted.push(cell);
  }, resolve);
  return cells.stopped === undefined ? walked(done + cells.done, left) : later(left, cells.stopped);
}

export async function redoAtOnce(
  state: CopyState,
  client: CopyUndoClient,
  restored: (from: number, to: number) => void,
  resolve: (id: number) => number,
): Promise<CopyWalk> {
  const left: string[] = [];
  const held = state.removed.length > 0 ? await client.read() : null;
  if (state.removed.length > 0 && !held) return later(left, 'Could not read this service.');
  const ids = new Map<number, number>();
  for (const entry of [...state.removed].reverse()) {
    const there = resolve(entry.id);
    if (held?.activities.some((row) => row.id === there)) {
      // It never left Rock, or came back another way: a second one is not made.
      ids.set(entry.id, there);
      state.added.push(there);
      state.removed = without(state.removed, entry);
      continue;
    }
    const { afterItemId } = entry.snapshot;
    const snapshot = { ...entry.snapshot, afterItemId: afterItemId === null ? null : (ids.get(afterItemId) ?? resolve(afterItemId)) };
    const result = await client.restore({ snapshot, requestKey: entry.requestKey });
    if (result.status !== 'saved') return later(left, result.error);
    ids.set(entry.id, result.itemId);
    restored(entry.id, result.itemId);
    state.added.push(result.itemId);
    state.removed = without(state.removed, entry);
  }
  const plan = await client.read();
  if (!plan) return later(left, 'Could not read this service.');
  state.seen = Promise.resolve(plan.loadedAt);
  const cells = await writeCells(plan, client, state.reverted, 'redo', left, (cell) => {
    state.reverted = without(state.reverted, cell);
    state.fields.push(cell);
  }, resolve);
  return cells.stopped === undefined ? walked(ids.size + cells.done, left) : later(left, cells.stopped);
}

/** The draft's change that puts `value` in a cell. */
const cellOp = (id: number, key: string, value: string, base: string): DraftOp =>
  key === SECTION_FIELD_KEY ? { kind: 'section', fields: [{ id, field: key, value, base }] } : { kind: 'set', id, field: key, value, restoring: true };

/** Undo or Redo as changes of the Table's draft: one step of it, and nothing sent. */
export async function walkInDraft(
  state: CopyState,
  way: 'undo' | 'redo',
  table: CopyTable,
  plan: ServicePlan,
  client: CopyUndoClient,
  restored: (from: number, to: number) => void,
): Promise<CopyWalk> {
  const left: string[] = [];
  let seen = await state.seen;
  if (seen === null) seen = await (state.seen = readStamp(client));
  if (seen === null) return later(left, 'Could not read this service.');
  if (!table.open()) return later(left, 'The view changed. Try again.');
  // The plan on screen is from before the copy: its rows are not there to compare yet.
  if (plan.loadedAt < seen) return later(left, 'The copied rows are still loading.');
  const step = `copy:${newOpId()}`;
  const live = () => table.rows().filter((row) => !table.deleted(row.id));
  const rowNow = (id: number) => live().find((row) => row.id === table.resolve(id));
  let done = 0;
  /** False when the draft takes no change now: what is left of the step stays to be asked again. */
  const cells = (list: readonly Cell[], moved: (cell: Cell) => void): boolean => {
    /** Rows whose song this step changed: the draft drops their key with it. */
    const newSong = new Set<number>();
    const songLeft = new Set<number>();
    for (const cell of inOrder(list, way)) {
      const [from, to] = way === 'undo' ? [cell.is, cell.was] : [cell.was, cell.is];
      const row = rowNow(cell.itemId);
      // A key that goes with a song just changed is put in as it was, over what the song left.
      if (cell.key === SONG_KEYS_FIELD_KEY && row && newSong.has(cell.itemId)) {
        if (to && table.apply(cellOp(row.id, cell.key, to, from), step) === null) {
          left.push(cellWords(plan, row, cell.key));
          continue;
        }
        done += 1;
        moved(cell);
        continue;
      }
      const value = row && valueOf(plan, row, cell.key);
      if (value !== undefined && same(plan, cell.key, value, to)) continue;
      // The draft takes what the runsheet shows; only "music, no song yet" has to be kept as Rock holds it.
      const written = way === 'undo' && unpicked(cell.key, cell.before) ? cell.before : to;
      if (value !== undefined && same(plan, cell.key, value, from) && table.busy()) return false;
      const keyOfLeftSong = cell.key === SONG_KEYS_FIELD_KEY && songLeft.has(cell.itemId);
      if (keyOfLeftSong || value === undefined || !same(plan, cell.key, value, from) || table.apply(cellOp(row!.id, cell.key, written, value), step) === null) {
        if (cell.key === SONG_FIELD_KEY) songLeft.add(cell.itemId);
        left.push(cellWords(plan, row, cell.key));
        continue;
      }
      done += 1;
      moved(cell);
      if (cell.key === SONG_FIELD_KEY) newSong.add(cell.itemId);
    }
    return true;
  };

  if (way === 'undo') {
    for (const id of [...state.added].reverse()) {
      const row = rowNow(id);
      if (row && !asArrived(plan, row, state.arriving)) {
        left.push(titleOf(row));
        continue;
      }
      if (row) {
        const all = table.rows();
        const position = all.findIndex((one) => one.id === row.id);
        const values = valuesOf(plan, row);
        const snapshot: ActivitySnapshot = {
          title: row.titleText,
          durationMinutes: row.durationMinutes,
          songItemId: row.unpickedMusic ? 0 : row.songItemId,
          attributeValues: values,
          afterItemId: all[position - 1]?.id ?? null,
          position,
        };
        if (table.apply({ kind: 'delete', id: row.id }, step) === null) return later(left, DRAFT_BUSY);
        state.removed.push({ id, snapshot, values, requestKey: newOpId() });
        done += 1;
      }
      state.added = without(state.added, id);
    }
    const all = cells(state.fields, (cell) => {
      state.fields = without(state.fields, cell);
      state.reverted.push(cell);
    });
    return all ? walked(done, left) : later(left, DRAFT_BUSY);
  }

  const ids = new Map<number, number>();
  for (const entry of [...state.removed].reverse()) {
    const { snapshot } = entry;
    let id: number | null = table.resolve(entry.id);
    if (table.deleted(id)) {
      if (table.apply({ kind: 'restore', id }, step) === null) return later(left, DRAFT_BUSY);
    } else if (!table.rows().some((row) => row.id === id)) {
      // Gone from Rock: it comes back as a new row of the draft, under the row it stood under.
      const after = snapshot.afterItemId;
      const all = table.rows();
      const anchor = after === null ? null : (ids.get(after) ?? (all.some((row) => row.id === table.resolve(after)) ? table.resolve(after) : (all[all.length - 1]?.id ?? null)));
      // What the runsheet showed, not Rock's snapshot: that keeps length and song apart and a person as a key.
      const values = {
        ...Object.fromEntries(Object.entries(entry.values).filter(([, value]) => value !== '')),
        ...(snapshot.songItemId === 0 ? { [SONG_FIELD_KEY]: UNPICKED_SONG } : {}),
      };
      id = table.apply({ kind: 'add', after: anchor, values }, step);
      if (id === null) return later(left, DRAFT_BUSY);
    }
    ids.set(entry.id, id);
    restored(entry.id, id);
    state.added.push(id);
    state.removed = without(state.removed, entry);
    done += 1;
  }
  const all = cells(state.reverted, (cell) => {
    state.reverted = without(state.reverted, cell);
    state.fields.push(cell);
  });
  return all ? walked(done, left) : later(left, DRAFT_BUSY);
}
