import 'server-only';

/**
 * The one Save of a runsheet draft (runsheet 542). Under the cell locks everything is checked against
 * one fresh read before the first write, then written as fields, new rows, section groups, moves and
 * deletes, and recorded as one version. Every step looks at what Rock holds before it writes, so the
 * same request can be sent again after any lost answer.
 */
import { createHash, randomUUID } from 'crypto';
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { htmlToPlainText } from '@/lib/richText';
import { serverLog } from '@/lib/serverLog';
import { acquireFieldLock, type FieldLock } from '@/lib/v3/fieldLock';
import { durationToStored } from '@/lib/v3/plan/duration';
import { anchorOrAbove, anchorsFirst, arrange, movedByOthers, orderedIds, planPlace, rowAbove } from '@/lib/v3/plan/draft/place';
import type {
  DraftApplyChange,
  DraftConflict,
  DraftItemResult,
  DraftItemState,
  DraftNewRow,
  DraftRowRef,
  DraftSectionGroup,
  DraftTarget,
  SaveDraftInput,
  SaveDraftResult,
} from '@/lib/v3/plan/draft/types';
import { canonicalFieldKey, fieldValuesEqual, findDisallowedMarkup, isRosterRow, resolveFieldKind, validateFieldValue } from '@/lib/v3/plan';
import { isStoredSection, parseSection, SECTION_FIELD_KEY, sectionToStored } from '@/lib/v3/plan/sections';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { titleKeys } from '@/lib/v3/songs/titleKey';
import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type ActivitySnapshot,
  type LastEditor,
  type PlanFailureReason,
  type PlanFieldKind,
  type PlanHistoryOutcome,
} from '@/lib/v3/plan/types';
import { endsTooEarly, endTooEarlyError } from '@/lib/v3/sections/change/timing';
import type { ApplySectionChangeInput } from '@/lib/v3/sections/change/types';
import type { V3ChangeEntryInput, V3ChangeLogEntry } from '@/lib/v3/store/types';
import { rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { songNumber } from '@/server-actions/v3/internal/songKeys';
import { invalidatePlanCache } from '@/server-actions/v3/internal/planCache';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { fetchChannelChangeLog, fetchChannelVersionHistory } from '@/server-actions/v3/internal/storeRepository';
import type { DynamicAttributeColumn } from '@/types/Runsheet';
import {
  bulkWrite,
  changedSince,
  createPendingRow,
  failure,
  FALLBACK_DURATION_ATTRIBUTE_ID,
  FIELD_BUSY_ERROR,
  finishPendingRow,
  itemTitle,
  opMarker,
  orderOnlyRow,
  pendingMarker,
  positionOf,
  readChannelRows,
  readItemColumns,
  recordPlanChanges,
  resolveOwnedItem,
  SAVE_FAILED_ERROR,
  snapshotOf,
  storedRaw,
  storedValue,
  timingRows,
  writeCopiedField,
  type PlanWriteContext,
  type RockItem,
  type SaveTrace,
} from './operations';
import {
  cellsOf,
  holdsContent,
  invalidChange,
  putBacks,
  runSectionChange,
  SECTIONS_UNAVAILABLE_ERROR,
  unknownValuesAllowed,
  type Pending,
} from './sectionOps';
import { readChannelInfo } from './sectionSummaries';

const log = serverLog('v3SaveDraft');

/** A Save runs in one request: nothing is started after this, so the answer still gets out. */
export const SAVE_TIME_BUDGET_MS = 40_000;
/** Cell locks asked for at the same time. */
const LOCKS_AT_ONCE = 25;
/** A lock lasts 60 s from its last renewal (fieldLock). */
const CELLS_RENEW_MS = 10_000;
export const OUT_OF_TIME_ERROR = 'Not saved yet: the save ran out of time.';
const ABOVE_NOT_SAVED_ERROR = 'The row above it was not saved.';
const NOT_PLACED_ERROR = 'Saved, but not yet in its place.';
const ABOVE_GONE_ERROR = 'The row above it was deleted. Move it again.';
/** The newest versions searched for what an earlier send of this Save recorded. */
const RECORDED_LOOKBACK = 200;

/** A refusal made before the first write. */
class Refused extends Error {
  constructor(
    readonly reason: PlanFailureReason,
    message: string,
    readonly target?: DraftTarget,
  ) {
    super(message);
  }
}

class Halted extends Error {}

/** What earlier sends of this Save recorded: a fingerprint per item, the ids of the rows made, and each send. */
interface Recorded {
  done: Map<string, string>;
  ids: Map<string, number>;
  sends: Set<string>;
}

async function readRecorded(channelId: number, saveKey: string): Promise<Recorded> {
  const recorded: Recorded = { done: new Map(), ids: new Map(), sends: new Set() };
  const config = getV3StoreConfig();
  if (!config) return recorded;
  try {
    // Newest first: what a later send recorded for an item stands.
    for (const { snapshot } of await fetchChannelVersionHistory(config, channelId, { limit: RECORDED_LOOKBACK })) {
      if (snapshot?.saveKey !== saveKey) continue;
      recorded.sends.add(String(snapshot.send));
      for (const [key, print] of Object.entries((snapshot.done ?? {}) as Record<string, string>)) {
        if (!recorded.done.has(key)) recorded.done.set(key, print);
      }
      for (const [key, id] of Object.entries((snapshot.ids ?? {}) as Record<string, number>)) {
        if (!recorded.ids.has(key)) recorded.ids.set(key, id);
      }
    }
  } catch (error) {
    log.warn('Could not read what this save recorded before:', error instanceof Error ? error.message : error);
  }
  return recorded;
}

/** The change log, newest first, or nothing when there is no store or it cannot be read. */
async function readLog(channelId: number): Promise<V3ChangeLogEntry[]> {
  const config = getV3StoreConfig();
  if (!config) return [];
  return fetchChannelChangeLog(config, channelId, { limit: 500 }).catch(() => []);
}

function editor(entry: V3ChangeLogEntry | undefined): LastEditor | null {
  return entry ? { personId: entry.actorPersonId, displayName: entry.actorDisplayName, changedAt: entry.changedAt } : null;
}

const fingerprint = (value: unknown) => createHash('sha1').update(JSON.stringify(value)).digest('hex');
const plain = (html: string) => htmlToPlainText(html);
const noun = (section: string | undefined) => (parseSection(section) ? 'section' : 'activity');
const isShownRow = (row: RockItem) => !isRosterRow({ title: row.Title });

interface Item {
  target: DraftTarget;
  /** The item's name in the version's record of this Save. */
  name: string;
  print: string;
  /** An earlier send of this Save stored and recorded it: it is not looked at or written again. */
  done: boolean;
  /** This send wrote it, or tried to. */
  wrote: boolean;
  ok: boolean;
  state?: DraftItemState;
  error?: string;
}

interface FieldItem extends Item {
  itemId: number;
  key: string;
  kind: PlanFieldKind;
  base: string | null;
  value: string;
  /** Typed back to what it was. */
  unchanged: boolean;
  restoring: boolean;
  songItemId?: number | null;
  /** The stored display before this send, when Rock did not hold the new value yet. */
  before: string | null;
}

interface RowItem extends Item {
  ref: string;
  row: DraftNewRow;
  marker: string;
  id: number | null;
  /** Stored whole. */
  made: boolean;
}

interface GroupItem extends Item {
  group: DraftSectionGroup;
  unconfirmed: boolean;
  cells: Array<{ itemId: DraftRowRef; field: string; baseValue: string | null; value: string; before: string | null }>;
}

interface MoveItem extends Item {
  itemId: number;
  after: DraftRowRef | null;
}

interface DeleteItem extends Item {
  itemId: number;
  baseFields: Record<string, string>;
}

/** One place the draft gives a row: a moved row, a new row or a new heading. */
interface Placing {
  ref: DraftRowRef;
  after: DraftRowRef | null;
  item: Item;
}

interface Save {
  ctx: PlanWriteContext;
  input: SaveDraftInput;
  columns: DynamicAttributeColumn[];
  /** The one fresh read everything is checked against. */
  rows: RockItem[];
  fields: FieldItem[];
  newRows: RowItem[];
  groups: GroupItem[];
  moves: MoveItem[];
  deletes: DeleteItem[];
  conflicts: DraftConflict[];
  /** Real ids of new rows and headings, by clientId and groupId. */
  ids: Map<string, number>;
  channelLock: FieldLock;
  locks: Map<string, FieldLock>;
  inTime: () => boolean;
  /** Renews every lock, and stops the Save when it is out of time: called before each Rock write. */
  guard: () => Promise<void>;
  /** The change log as it was before this send wrote anything. */
  log: V3ChangeLogEntry[];
  /** The key each row held before a song write of this send cleared it. */
  clearedKeys: Map<number, string>;
}

const itemsOf = (save: Save): Item[] => [...save.fields, ...save.newRows, ...save.groups, ...save.moves, ...save.deletes];

function item(target: DraftTarget, name: string, print: unknown, recorded: Recorded): Item {
  const hash = fingerprint(print);
  return { target, name, print: hash, done: recorded.done.get(name) === hash, wrote: false, ok: false };
}

function buildItems(input: SaveDraftInput, columns: DynamicAttributeColumn[], recorded: Recorded) {
  const fields = input.fields.map((change): FieldItem => {
    const key = canonicalFieldKey(change.field);
    const target: DraftTarget = { kind: 'field', itemId: change.itemId, field: change.field };
    const kind = resolveFieldKind(key, columns);
    if (!kind || ((kind === 'song' || kind === 'songKeys' || kind === 'section') && !columns.some((col) => col.key === key))) {
      throw new Refused('invalid', 'This field cannot be edited.', target);
    }
    const invalid =
      validateFieldValue(kind, change.value, { restoring: change.restoring }) ??
      (kind === 'section' && /^(end|length):/.test(change.value) && !isStoredSection(change.value) ? 'Invalid section time.' : null);
    if (invalid) throw new Refused('rejected', invalid, target);
    return {
      ...item(target, `field:${change.itemId}:${key}`, [change.baseValue, change.value, change.edit ?? 0, ...(change.songItemId === undefined ? [] : [change.songItemId])], recorded),
      itemId: change.itemId,
      key,
      kind,
      base: change.baseValue,
      value: change.value,
      unchanged: fieldValuesEqual(kind, change.baseValue, change.value),
      restoring: Boolean(change.restoring),
      songItemId: change.songItemId,
      before: null,
    };
  });
  // A song clears its key; keys must also be stored before titles and other fields.
  const priority = (kind: PlanFieldKind) => kind === 'song' ? 0 : kind === 'songKeys' ? 1 : 2;
  fields.sort((a, b) => priority(a.kind) - priority(b.kind));

  const newRows = input.newRows.map((row): RowItem => {
    const target: DraftTarget = { kind: 'row', clientId: row.clientId };
    const invalid = validateFieldValue('title', row.title);
    if (invalid) throw new Refused('rejected', invalid, target);
    if (row.songItemId && !columns.some((col) => col.key === SONG_FIELD_KEY)) throw new Refused('rejected', 'This field cannot be edited.', target);
    for (const [key, value] of Object.entries(row.attributeValues ?? {})) {
      if (key === SECTION_FIELD_KEY ? !value : key === TITLE_FIELD_KEY || key === DURATION_FIELD_KEY || key === SONG_FIELD_KEY) continue;
      // A key the runsheet has no attribute for would be dropped without a word.
      const exists = columns.some((col) => col.key === key);
      if (!exists || (key !== SIBLINGKEY_ATTRIBUTE_KEY && resolveFieldKind(key, columns) === null)) {
        throw new Refused('rejected', key === SECTION_FIELD_KEY ? SECTIONS_UNAVAILABLE_ERROR : `${key}: this field cannot be edited.`, target);
      }
      const markup = findDisallowedMarkup(value);
      if (markup) throw new Refused('rejected', `${key}: rich text was not sanitised: ${markup}.`, target);
      if (key === SECTION_FIELD_KEY && /^(end|length):/.test(value) && !isStoredSection(value)) {
        throw new Refused('rejected', 'Invalid section time.', target);
      }
      const invalidKeys = key === SONG_KEYS_FIELD_KEY ? validateFieldValue('songKeys', value) : null;
      if (invalidKeys) throw new Refused('rejected', invalidKeys, target);
    }
    return {
      ...item(target, `row:${row.clientId}`, row, recorded),
      ref: row.clientId,
      row,
      marker: opMarker(`sd-${input.saveKey}:${row.clientId}`),
      id: recorded.ids.get(row.clientId) ?? null,
      made: false,
    };
  });

  const groups = input.groups.map((group): GroupItem => {
    const target: DraftTarget = { kind: 'group', groupId: group.groupId };
    if (!columns.some((col) => col.key === SECTION_FIELD_KEY)) throw new Refused('rejected', SECTIONS_UNAVAILABLE_ERROR, target);
    const invalid = invalidChange({
      fields: group.fields.map((cell) => ({ ...cell, itemId: 0 })),
      insert: group.insert && { ...group.insert, beforeItemId: null },
    });
    if (invalid) throw new Refused(invalid.reason, invalid.error, target);
    return {
      ...item(target, `group:${group.groupId}`, group, recorded),
      group,
      unconfirmed: false,
      cells: group.fields.map((cell) => ({ ...cell, before: null })),
    };
  });

  const moves = input.moves.map(({ itemId, afterItemId, edit = 0 }): MoveItem => {
    // With the row it was under: the same place asked for again after a later draft is a new move.
    const from = input.baseOrder[input.baseOrder.indexOf(itemId) - 1] ?? null;
    return { ...item({ kind: 'move', itemId }, `move:${itemId}`, [afterItemId, from, edit], recorded), itemId, after: afterItemId };
  });
  const deletes = input.deletes.map(
    ({ itemId, baseFields }): DeleteItem => ({ ...item({ kind: 'delete', itemId }, `delete:${itemId}`, itemId, recorded), itemId, baseFields }),
  );
  return { fields, newRows, groups, moves, deletes };
}

/** A missing row that is on another runsheet refuses the request; one that is gone is for the caller. */
async function assertNotForeign(ctx: PlanWriteContext, itemId: number, target: DraftTarget): Promise<void> {
  const owned = await resolveOwnedItem(ctx.channelId, itemId);
  if ('status' in owned && owned.reason !== 'not-found') throw new Refused(owned.reason, owned.error, target);
}

const holds = (row: RockItem, kind: PlanFieldKind, key: string, value: string | null) =>
  storedValue(row, kind, key).candidates.some((candidate) => fieldValuesEqual(kind, value, candidate));

/** The content a new row is created with. A heading takes no time. */
function contentOf({ title, durationMinutes, songItemId, attributeValues = {} }: DraftNewRow) {
  const values = Object.fromEntries(
    Object.entries(attributeValues).filter(([key, value]) => value && key !== TITLE_FIELD_KEY && key !== DURATION_FIELD_KEY && key !== SONG_FIELD_KEY),
  );
  return {
    title,
    durationMinutes: parseSection(values[SECTION_FIELD_KEY]) ? 0 : durationMinutes,
    songItemId: songItemId ?? null,
    attributeValues: values,
  };
}

/**
 * Cells of an already made new row that hold something other than what this request leaves in it.
 * `whole`: the earlier send finished the row.
 */
function differences(found: RockItem, row: DraftNewRow, groups: readonly DraftSectionGroup[], columns: readonly DynamicAttributeColumn[], whole: boolean) {
  const content = contentOf(row);
  // Sent empty because the person emptied it: a row made earlier may still hold what was there. A
  // cell the request does not name is left alone, so what Rock fills in by itself is not asked about.
  const emptied = Object.entries(row.attributeValues ?? {}).filter(([, value]) => value === '');
  const wanted: Record<string, string> = {
    ...Object.fromEntries(emptied),
    ...content.attributeValues,
    [TITLE_FIELD_KEY]: content.title,
    [DURATION_FIELD_KEY]: String(content.durationMinutes),
    [SONG_FIELD_KEY]: String(content.songItemId ?? ''),
  };
  // A section group of the same draft writes over what the row was made with, then or on a later send.
  const written = new Map(groups.flatMap((group) => group.fields).flatMap((cell) => (cell.itemId === row.clientId ? [[cell.field, cell.value]] : [])));
  return Object.entries(wanted).flatMap(([field, yours]) => {
    const kind = resolveFieldKind(field, columns);
    const theirs = storedRaw(found, field);
    // What an unfinished row does not hold yet is still to be written, and is no one's change. A
    // finished row is not written again, so an empty cell there is asked about, not passed over.
    if (!kind || (!theirs && !whole) || field === SIBLINGKEY_ATTRIBUTE_KEY) return [];
    const same = [yours, written.get(field)].some((value) => value !== undefined && holds(found, kind, field, value));
    return same ? [] : [{ field, yours, theirs: storedValue(found, kind, field).display }];
  });
}

const resolve = (save: Save, ref: DraftRowRef): number | null => (typeof ref === 'number' ? ref : save.ids.get(ref) ?? null);

function placings(save: Save): Placing[] {
  return [
    ...save.moves.map((move): Placing => ({ ref: move.itemId, after: move.after, item: move })),
    ...save.newRows.map((row): Placing => ({ ref: row.ref, after: row.row.afterItemId, item: row })),
    ...save.groups.flatMap((group): Placing[] =>
      group.group.insert ? [{ ref: group.group.groupId, after: group.group.insert.afterItemId, item: group }] : [],
    ),
  ];
}

/** Each placed row with its anchor before it. An anchor that is a row of this draft counts by its ref. */
function inAnchorOrder(save: Save): Placing[] {
  const all = placings(save);
  const byRef = new Map(all.map((placing) => [placing.ref, placing]));
  const order = anchorsFirst(new Map(all.map((placing) => [placing.ref, placing.after])));
  if (!order) throw new Refused('invalid', 'Two rows cannot each be under the other.');
  return order.map((ref) => byRef.get(ref)!);
}

/**
 * The row `placing` goes under, among those `present` (null: the top). A row of this draft that is
 * gone, or was never made, gives way to what it was to go under, and a row someone else deleted to the
 * row above it, after anything the draft puts under that one. Undefined when nothing says where.
 */
function anchorFor(save: Save, placing: Placing, present: ReadonlySet<DraftRowRef>): DraftRowRef | null | undefined {
  const all = placings(save);
  const refOf = (ref: DraftRowRef) => resolve(save, ref) ?? ref;
  const seen = new Set<DraftRowRef>([refOf(placing.ref)]);
  for (let ref = placing.after; ref !== null; ) {
    const id = refOf(ref);
    if (seen.has(id)) return undefined;
    seen.add(id);
    if (present.has(id)) return id;
    const made = all.find((other) => refOf(other.ref) === id);
    if (made) {
      ref = made.after;
      continue;
    }
    if (typeof id !== 'number') return undefined;
    const numbers = new Set([...present].filter((one): one is number => typeof one === 'number'));
    let above = anchorOrAbove(id, numbers, save.input.baseOrder);
    if (above === undefined) return undefined;
    for (;;) {
      const next = all.find((other) => other.after === above && !seen.has(refOf(other.ref)) && present.has(refOf(other.ref)));
      if (!next) return above;
      above = refOf(next.ref) as number;
      seen.add(above);
    }
  }
  return null;
}

/** The id of the row `placing` moves and of the row it goes under, or null when they cannot be told. */
function placeOf(save: Save, placing: Placing, present: ReadonlySet<number>): { id: number; anchor: number | null } | null {
  const id = resolve(save, placing.ref);
  if (id === null || !present.has(id)) return null;
  const anchor = anchorFor(save, placing, present);
  return anchor === undefined || typeof anchor === 'string' ? null : { id, anchor };
}

/** Those with a deleted row above them go last, so the rows that stayed are placed first. */
function goneLast(save: Save, ordered: readonly Placing[], present: ReadonlySet<number>): Placing[] {
  const gone = new Set<DraftRowRef>();
  for (const placing of ordered) {
    const after = placing.after;
    if (after !== null && (gone.has(after) || (typeof after === 'number' && !present.has(after)))) gone.add(placing.ref);
  }
  return [...ordered].sort((a, b) => Number(gone.has(a.ref)) - Number(gone.has(b.ref)));
}

/** Whether a row is directly under its anchor, not counting rows others added or rows still to be placed. */
function inPlace(save: Save, rows: RockItem[], { id, anchor }: { id: number; anchor: number | null }, waiting: ReadonlySet<number>): boolean {
  const known = new Set([...save.input.baseOrder, ...save.ids.values()]);
  const ids = orderedIds(rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 })), save.input.baseOrder);
  return rowAbove(ids, id, (other) => other === anchor || (known.has(other) && !waiting.has(other))) === anchor;
}

const placedIds = (save: Save, list: readonly Placing[]) => new Set(list.flatMap((placing) => resolve(save, placing.ref) ?? []));

/** Checks every item against the one fresh read, filling `save.conflicts`. Throws Refused. */
async function check(save: Save): Promise<void> {
  const { ctx, columns, rows, input } = save;
  const byId = new Map(rows.map((row) => [row.Id, row]));
  const changeLog = save.log;
  const conflict = (found: DraftConflict) => {
    save.conflicts.push(found);
    const owner = itemsOf(save).find((one) => one.target === found.target);
    if (owner) owner.state = 'review';
  };
  const gone = async (target: DraftTarget, itemId: number) => {
    await assertNotForeign(ctx, itemId, target);
    const entry = changeLog.find((e) => e.itemId === itemId && e.fieldKey === 'activity' && e.afterValue === null);
    conflict({ kind: 'deleted', target, itemId, by: editor(entry) });
  };
  const valueConflict = async (target: DraftTarget, row: RockItem, kind: PlanFieldKind, field: string, yours: string) => {
    const stored = storedValue(row, kind, field);
    const entry = changeLog.find((e) => e.itemId === row.Id && e.fieldKey === field);
    const theirs = entry && stored.candidates.some((candidate) => fieldValuesEqual(kind, entry.afterValue, candidate));
    conflict({ kind: 'value', target, itemId: row.Id, field, yours, theirs: stored.display, by: editor(theirs ? entry : undefined) });
  };
  /** Sets `before` when the cell is still to be written; a cell holding something else is a conflict. */
  const checkCell = async (target: DraftTarget, itemId: number, kind: PlanFieldKind, key: string, base: string | null, value: string) => {
    const row = byId.get(itemId);
    if (!row) {
      await gone(target, itemId);
      return null;
    }
    if (holds(row, kind, key, value)) return null;
    if (!holds(row, kind, key, base)) {
      await valueConflict(target, row, kind, key, value);
      return null;
    }
    return storedValue(row, kind, key).display;
  };

  // Rows an earlier send of this Save made, finished or not.
  for (const made of save.newRows) {
    const marked = rows.find((row) => row.ForeignKey === made.marker || row.ForeignKey === pendingMarker(made.marker));
    made.id = marked?.Id ?? made.id;
    if (made.id === null) continue;
    save.ids.set(made.ref, made.id);
    // Stored as this request has it: what others have done to it since is theirs.
    if (made.done) continue;
    const found = byId.get(made.id);
    // Recorded as made and no longer there: someone deleted it, so it is not made again unasked.
    if (!found) await gone(made.target, made.id);
    for (const difference of found ? differences(found, made.row, input.groups, columns, found.ForeignKey === made.marker) : []) {
      const entry = changeLog.find((e) => e.itemId === made.id && e.fieldKey === difference.field);
      conflict({ kind: 'value', target: made.target, itemId: made.id, ...difference, by: editor(entry) });
    }
  }
  for (const group of save.groups) {
    if (!group.group.insert) continue;
    const marker = opMarker(`sc-${input.saveKey}:${group.group.groupId}`);
    const marked = rows.find((row) => row.ForeignKey === marker || row.ForeignKey === pendingMarker(marker));
    const id = marked?.Id ?? save.ids.get(group.group.groupId);
    if (id === undefined) continue;
    save.ids.set(group.group.groupId, id);
    if (!group.done && !byId.has(id)) await gone(group.target, id);
    const made = byId.get(id);
    if (group.done || !made) continue;
    // Made by a send whose answer was lost: running the group again does not write the heading, so a
    // change to it is asked about as cells of that row, which a pick can then write.
    const { title, section } = group.group.insert;
    const ask = (field: string, yours: string, theirs: string) => {
      const entry = changeLog.find((e) => e.itemId === id && e.fieldKey === field);
      conflict({ kind: 'value', target: { kind: 'row', clientId: group.group.groupId }, itemId: id, field, yours, theirs, by: editor(entry) });
    };
    if (itemTitle(made) !== '' && !holds(made, 'title', TITLE_FIELD_KEY, title)) ask(TITLE_FIELD_KEY, title, itemTitle(made));
    const timing = sectionToStored(section);
    const held = storedRaw(made, SECTION_FIELD_KEY);
    if (held !== '' && !holds(made, 'section', SECTION_FIELD_KEY, timing)) ask(SECTION_FIELD_KEY, timing, held);
  }

  // A key that an earlier send left unwritten after storing its song, which cleared it, goes over the empty one.
  for (const field of save.fields) {
    const row = byId.get(field.itemId);
    const song = save.fields.find((one) => one.itemId === field.itemId && one.kind === 'song');
    if (field.kind !== 'songKeys' || field.done || !field.value || !row || !song || song.unchanged) continue;
    if (storedRaw(row, field.key) || !holds(row, song.kind, song.key, song.value)) continue;
    field.base = '';
    field.unchanged = false;
  }

  for (const field of save.fields) {
    if (field.done) continue;
    const row = byId.get(field.itemId);
    const pendingSong = songFieldToWrite(save, field.itemId);
    if (field.kind === 'songKeys' && field.songItemId !== undefined && row && !pendingSong &&
        songNumber(storedRaw(row, SONG_FIELD_KEY)) !== (field.songItemId ?? 0)) {
      await valueConflict(field.target, row, field.kind, field.key, field.value);
      continue;
    }
    if (field.unchanged) continue;
    field.before = await checkCell(field.target, field.itemId, field.kind, field.key, field.base, field.value);
  }
  // A key named beside a song this send writes is written after it, also when Rock holds that key already.
  for (const field of save.fields) {
    const row = byId.get(field.itemId);
    if (field.kind !== 'songKeys' || !row || !songFieldToWrite(save, field.itemId) || field.state) continue;
    field.done = false;
    field.unchanged = false;
    field.before = storedValue(row, field.kind, field.key).display;
  }

  const pendingSections: Pending[] = [];
  for (const group of save.groups) {
    if (group.done) continue;
    const { fields, insert, remove } = group.group;
    const known = group.cells.map(({ itemId, field, baseValue, value }) => ({ itemId: typeof itemId === 'number' ? itemId : -1, field, baseValue, value }));
    if (fields.length > 0 && !(await unknownValuesAllowed(ctx.channelId, known))) {
      throw new Refused('rejected', 'This section time could not be found in the version history. Nothing was changed.', group.target);
    }
    for (const cell of group.cells) {
      if (typeof cell.itemId !== 'number') continue;
      const kind = cell.field === SECTION_FIELD_KEY ? 'section' : 'duration';
      cell.before = await checkCell(group.target, cell.itemId, kind, cell.field, cell.baseValue, cell.value);
      const row = byId.get(cell.itemId);
      if (row && cell.before !== null && kind === 'section') pendingSections.push({ change: { ...cell, itemId: row.Id }, kind, row });
    }
    const before = insert?.beforeItemId;
    if (typeof before === 'number' && !save.ids.has(group.group.groupId) && !byId.has(before)) await gone(group.target, before);
    if (remove) {
      const row = byId.get(remove.itemId);
      if (!row) {
        await assertNotForeign(ctx, remove.itemId, group.target);
        continue;
      }
      const changes = changedSince(row, remove.baseFields, columns);
      if (changes.length > 0) {
        const entry = changeLog.find((e) => e.itemId === row.Id);
        conflict({ kind: 'changed', target: group.target, itemId: row.Id, changes, by: editor(entry) });
      } else if (!parseSection(storedRaw(row, SECTION_FIELD_KEY))) {
        throw new Refused('invalid', 'Only a section can be removed this way.', group.target);
      } else if (holdsContent(row, columns)) {
        throw new Refused('rejected', 'This section has people, notes or a song now. Delete it from its own menu.', group.target);
      }
    }
  }

  const present = new Set(byId.keys());
  const ordered = goneLast(save, inAnchorOrder(save), present);
  const moving = new Set(save.moves.map((move) => move.itemId));
  const waiting = placedIds(save, ordered);
  const ids = orderedIds(rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 })), input.baseOrder);
  for (const placing of ordered) {
    const move = save.moves.find((one) => one === placing.item);
    if (!move || move.done) continue;
    if (!byId.has(move.itemId)) {
      await gone(move.target, move.itemId);
      continue;
    }
    const place = placeOf(save, placing, present);
    const others = new Set([...waiting].filter((id) => id !== move.itemId));
    if (place && inPlace(save, rows, place, others)) continue;
    if (!movedByOthers(ids, input.baseOrder, move.itemId, moving)) continue;
    const entry = changeLog.find((e) => e.itemId === move.itemId && e.fieldKey === 'order');
    conflict({
      kind: 'moved',
      target: move.target,
      itemId: move.itemId,
      yoursAfterItemId: move.after,
      theirsAfterItemId: rowAbove(ids, move.itemId, (id) => input.baseOrder.includes(id)),
      by: editor(entry),
    });
  }

  for (const deleted of save.deletes) {
    if (deleted.done) continue;
    const row = byId.get(deleted.itemId);
    if (!row) {
      await assertNotForeign(ctx, deleted.itemId, deleted.target);
      continue;
    }
    const changes = changedSince(row, deleted.baseFields, columns);
    if (changes.length === 0) continue;
    const entry = changeLog.find((e) => e.itemId === row.Id && changes.some((change) => change.field === e.fieldKey));
    conflict({ kind: 'changed', target: deleted.target, itemId: row.Id, changes, by: editor(entry) });
  }

  if (save.conflicts.length === 0) await checkSetTimes(save, ordered, pendingSections);
}

/** No heading whose time this Save sets may end at or before its start, once all of the Save is in. */
async function checkSetTimes(save: Save, ordered: readonly Placing[], pendingSections: Pending[]): Promise<void> {
  const { ctx, rows } = save;
  const timed = new Map(timingRows(rows).map((row) => [row.id as DraftRowRef, { ...row, id: row.id as DraftRowRef }]));
  const titles = new Map<DraftRowRef, string>(rows.map((row) => [row.Id, itemTitle(row)]));
  const set = new Map<DraftRowRef, DraftTarget>();
  const change = (ref: DraftRowRef, field: string, value: string, target: DraftTarget, judged = true) => {
    const id = resolve(save, ref);
    const row = timed.get(id ?? ref);
    if (!row) return;
    if (field === DURATION_FIELD_KEY) row.durationMinutes = Number(value) || 0;
    if (field !== SECTION_FIELD_KEY) return;
    row.section = parseSection(value);
    if (judged) set.set(row.id, target);
  };
  /** A row this Save makes is not on the runsheet yet: it takes part under its ref. */
  const add = (ref: string, title: string, durationMinutes: number, section: string, target: DraftTarget) => {
    if (save.ids.has(ref)) return;
    timed.set(ref, { id: ref, durationMinutes, section: parseSection(section) });
    titles.set(ref, title);
    if (section) set.set(ref, target);
  };
  for (const { ref, row, target } of save.newRows) {
    const content = contentOf(row);
    add(ref, content.title, content.durationMinutes, content.attributeValues[SECTION_FIELD_KEY] ?? '', target);
  }
  for (const { group, target } of save.groups) {
    if (group.insert) add(group.groupId, group.insert.title, 0, sectionToStored(group.insert.section), target);
  }
  // Only the cells this send writes. An older time put back is not judged, as saveField does not.
  for (const field of save.fields) if (field.before !== null) change(field.itemId, field.key, field.value, field.target, !field.restoring);
  for (const group of save.groups) {
    if (!group.done) for (const cell of group.cells) change(cell.itemId, cell.field, cell.value, group.target);
  }
  for (const id of await putBacks(ctx, pendingSections)) set.delete(id);
  if (set.size === 0) return;

  const removed = new Set<DraftRowRef>([...save.deletes.map((d) => d.itemId), ...save.groups.flatMap((g) => g.group.remove?.itemId ?? [])]);
  const refOf = (ref: DraftRowRef) => resolve(save, ref) ?? ref;
  const current = [...timed.keys()];
  const present = new Set(current);
  const anchors = ordered.flatMap((placing) => {
    const anchor = anchorFor(save, placing, present);
    return present.has(refOf(placing.ref)) && anchor !== undefined ? [[refOf(placing.ref), anchor] as const] : [];
  });
  const final = arrange(current, anchors, () => true).filter((ref) => !removed.has(ref));
  const projected = final.map((ref, index) => ({ ...timed.get(ref)!, id: index }));
  const bad = endsTooEarly(projected, new Set(final.flatMap((ref, index) => (set.has(ref) ? [index] : []))));
  if (bad !== null) throw new Refused('rejected', endTooEarlyError(plain(titles.get(final[bad]) ?? '')), set.get(final[bad]));
}

/**
 * Runs a step, and once more when it did not report success: each step reads what Rock holds before
 * it writes, so an answer lost on the way is found the second time. False leaves the item not stored.
 */
async function attempt(save: Save, one: Item, step: () => Promise<boolean>): Promise<boolean> {
  for (let tries = 0; tries < 2; tries++) {
    if (!save.inTime()) {
      one.error = OUT_OF_TIME_ERROR;
      return false;
    }
    try {
      await save.guard();
      one.wrote = true;
      if (await step()) {
        one.error = undefined;
        return true;
      }
      if (one.state) return false;
    } catch (error) {
      if (error instanceof Halted) {
        one.error = error.message;
        return false;
      }
      log.warn('A save step failed:', error instanceof Error ? error.message : error);
    }
    one.error ??= SAVE_FAILED_ERROR;
  }
  return false;
}

/** The row's song change that this send still has to write. */
const songFieldToWrite = (save: Save, itemId: number) =>
  save.fields.find((field) => field.itemId === itemId && field.kind === 'song' && !field.done && !field.unchanged && field.before !== null);

/** True when a title change takes the typed song key away: "Song (Bb)" to "Song". */
const dropsTitleKey = (before: string | null, after: string) => {
  const typed = (html: string) => titleKeys(plain(html).replace(/\s+/g, ' ').trim());
  return before !== null && Boolean(typed(before)) && !typed(after);
};

async function writeFields(save: Save): Promise<void> {
  const byId = new Map(save.rows.map((row) => [row.Id, row]));
  for (const field of save.fields) {
    if (field.done || field.unchanged || field.before === null) continue;
    const row = byId.get(field.itemId)!;
    const { kind, key, value, base } = field;
    const pendingKey = kind === 'title' && save.fields.find((one) => one.itemId === field.itemId && one.kind === 'songKeys' && !one.done && !one.unchanged && one.before !== null && !one.ok);
    if (pendingKey) {
      field.error = pendingKey.error ?? SAVE_FAILED_ERROR;
      continue;
    }
    // A key is for the song this Save gives the row: without that song it is not written. A title
    // keeps its typed key too, which is still the key of the song the row holds.
    const song = kind === 'songKeys' || (kind === 'title' && dropsTitleKey(base, value)) ? songFieldToWrite(save, field.itemId) : undefined;
    if (song && !song.ok) {
      field.error = song.error ?? SAVE_FAILED_ERROR;
      continue;
    }
    const trace: SaveTrace = {};
    field.ok = await attempt(save, field, async () => {
      const outcome = await writeCopiedField({
        ctx: save.ctx,
        item: row,
        kind,
        key,
        value,
        ...(kind === 'duration' ? { storedForm: durationToStored(Number(value)) } : {}),
        columns: save.columns,
        checkLease: save.guard,
        staleness: async (latest) => {
          const stored = storedValue(latest, kind, key);
          if (kind === 'songKeys' && field.songItemId !== undefined &&
              songNumber(storedRaw(latest, SONG_FIELD_KEY)) !== (field.songItemId ?? 0)) {
            return { status: 'conflict', itemId: latest.Id, field: key, theirs: stored.display, by: null };
          }
          if (holds(latest, kind, key, value)) return { status: 'saved', itemId: latest.Id, field: key, value: stored.display, history: { recorded: false } };
          // Empty because this Save's own song write cleared it, which is no one else's change.
          const cleared = kind === 'songKeys' && save.clearedKeys.has(field.itemId) && holds(latest, kind, key, '');
          return cleared || holds(latest, kind, key, base) ? null : { status: 'conflict', itemId: latest.Id, field: key, theirs: stored.display, by: null };
        },
        attempt: { key, kind, before: { value: storedRaw(row, key) }, confirmed: false },
        trace,
        confirmed: [],
      });
      if (outcome.ok) return true;
      if (!('early' in outcome)) return false;
      if (outcome.early.status === 'saved') return true;
      if (outcome.early.status !== 'conflict') return false;
      // Changed by someone who takes no cell lock, after the check.
      field.state = 'review';
      save.conflicts.push({ kind: 'value', target: field.target, itemId: field.itemId, field: key, yours: value, theirs: outcome.early.theirs, by: null });
      return false;
    });
    if (trace.clearedKeys && !save.clearedKeys.has(field.itemId)) save.clearedKeys.set(field.itemId, trace.clearedKeys);
  }
}

/** A duration with seconds is stored in durationToStored's form, which the row writer does not make. */
async function storeSeconds(save: Save, row: RockItem, minutes: number): Promise<RockItem> {
  const stored = durationToStored(minutes);
  if (stored === String(minutes) || storedRaw(row, DURATION_FIELD_KEY)) return row;
  const attributeId = save.columns.find((col) => col.key === DURATION_FIELD_KEY)?.id ?? FALLBACK_DURATION_ATTRIBUTE_ID;
  const values = (await rockGet('/AttributeValues', { $filter: `EntityId eq ${row.Id} and AttributeId eq ${attributeId}`, $select: 'Id' }, true)) as Array<{ Id?: number }> | null;
  await save.guard();
  if (values?.[0]?.Id) await rockPatch(`/AttributeValues/${values[0].Id}`, { Value: stored });
  else await rockPost('/AttributeValues', { AttributeId: attributeId, EntityId: row.Id, Value: stored });
  return { ...row, AttributeValues: { ...row.AttributeValues, [DURATION_FIELD_KEY]: { Value: stored } } };
}

async function makeRow(save: Save, made: RowItem): Promise<boolean> {
  const content = contentOf(made.row);
  const pending = pendingMarker(made.marker);
  const rows = await readChannelRows(save.ctx.channelId);
  const found = rows.find((row) => row.ForeignKey === made.marker || row.ForeignKey === pending);
  if (found) {
    made.id = found.Id;
    save.ids.set(made.ref, found.Id);
    if (found.ForeignKey === made.marker) return true;
  }
  let row = found;
  if (!row) {
    // It goes near its place now; the moves step puts it exactly there.
    const anchor = made.row.afterItemId;
    const above = anchor === null ? null : resolve(save, anchor);
    const near = above === null ? null : anchorOrAbove(above, new Set(rows.map((one) => one.Id)), save.input.baseOrder);
    const index = anchor === null ? 0 : near == null ? rows.length : positionOf(rows, near) + 1;
    await save.guard();
    const created = await createPendingRow(save.ctx, rows, content, index, pending, save.guard);
    if ('status' in created) return false;
    row = created;
    made.id = row.Id;
    save.ids.set(made.ref, row.Id);
  }
  await save.guard();
  row = await storeSeconds(save, row, content.durationMinutes);
  await save.guard();
  return (await finishPendingRow(save.ctx, row, content, made.marker, save.guard)) === 'saved';
}

async function writeRows(save: Save, ordered: readonly Placing[]): Promise<void> {
  for (const placing of ordered) {
    const made = save.newRows.find((one) => one === placing.item);
    if (!made || made.done) continue;
    const anchor = made.row.afterItemId;
    if (typeof anchor === 'string' && resolve(save, anchor) === null && save.newRows.some((one) => one.ref === anchor)) {
      made.error = ABOVE_NOT_SAVED_ERROR;
      continue;
    }
    made.made = await attempt(save, made, () => makeRow(save, made));
  }
}

async function writeGroup(save: Save, group: GroupItem): Promise<boolean> {
  const { groupId, insert, remove } = group.group;
  const refs = [...group.cells.map((cell) => cell.itemId), ...(insert?.beforeItemId == null ? [] : [insert.beforeItemId])];
  if (refs.some((ref) => resolve(save, ref) === null)) {
    group.error = ABOVE_NOT_SAVED_ERROR;
    return false;
  }
  const change: ApplySectionChangeInput = {
    channelId: save.ctx.channelId,
    requestKey: `${save.input.saveKey}:${groupId}`,
    fields: group.cells.map(({ itemId, field, baseValue, value }) => ({ itemId: resolve(save, itemId)!, field, baseValue, value })),
    ...(insert
      ? { insert: { beforeItemId: insert.beforeItemId === null ? null : resolve(save, insert.beforeItemId), title: insert.title, section: insert.section } }
      : {}),
    ...(remove
      ? { remove: { itemId: remove.itemId, title: remove.baseFields[TITLE_FIELD_KEY] ?? '', section: remove.baseFields[SECTION_FIELD_KEY] ?? '' } }
      : {}),
  };
  // Its own version entries are not recorded: this Save's one version holds them.
  const result = await runSectionChange({ ...save.ctx, collect: [] }, change, {
    channelLock: save.channelLock,
    locks: save.locks,
    guard: save.guard,
    onUnconfirmed: () => {
      group.unconfirmed = true;
    },
  });
  if (result.status === 'saved') {
    if (result.insertedItemId !== null) save.ids.set(groupId, result.insertedItemId);
    group.unconfirmed = false;
    return true;
  }
  if (result.status === 'conflict') {
    group.state = 'review';
    const mine = group.cells.find((cell) => resolve(save, cell.itemId) === result.itemId && cell.field === result.field);
    save.conflicts.push({ kind: 'value', target: group.target, itemId: result.itemId, field: result.field, yours: mine?.value ?? '', theirs: result.theirs, by: result.by });
    return false;
  }
  group.error = result.error;
  // Not tried again on top of what could not be put back.
  if (group.unconfirmed) group.state = 'not-confirmed';
  return false;
}

async function writeGroups(save: Save): Promise<void> {
  for (const group of save.groups) {
    if (group.done) continue;
    group.ok = await attempt(save, group, () => writeGroup(save, group));
  }
}

/** Puts one row under its anchor. True when it is there, having written nothing if it already was. */
async function placeRow(save: Save, placing: Placing, waiting: ReadonlySet<number>, rows: RockItem[]): Promise<boolean> {
  const place = placeOf(save, placing, new Set(rows.map((row) => row.Id)));
  if (!place) return false;
  if (inPlace(save, rows, place, waiting)) return true;
  const byId = new Map(rows.map((row) => [row.Id, row]));
  const { pushed, moved } = planPlace(
    rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 })),
    place.id,
    place.anchor,
    (id) => isShownRow(byId.get(id)!),
  );
  // The others make room first and the row moves last, each write after a check of the time left.
  for (const batch of [pushed, [moved]]) {
    if (batch.length === 0) continue;
    await save.guard();
    const write = await bulkWrite(save.ctx, batch.map(({ id, order }) => orderOnlyRow(byId.get(id)!, order)), [], save.guard, undefined, true);
    if (!write.ok) return false;
  }
  return true;
}

/** Puts every moved row, new row and new heading where the draft has it, anchors first. */
async function writeMoves(save: Save, ordered: readonly Placing[], placed: Set<Item>): Promise<void> {
  const waiting = placedIds(save, ordered);
  /** The runsheet as last read, dropped after a write. */
  let known: RockItem[] | null = null;
  for (const placing of ordered) {
    const { item: one } = placing;
    const id = resolve(save, placing.ref);
    if (id !== null) waiting.delete(id);
    const move = save.moves.includes(one as MoveItem);
    if (one.done) {
      placed.add(one);
      continue;
    }
    // A new row or heading that was not made has no place to be given.
    if (!move && (id === null || one.state === 'not-confirmed')) continue;
    const anchorRef = placing.after;
    if (typeof anchorRef === 'string' && resolve(save, anchorRef) === null) {
      one.error ??= ABOVE_NOT_SAVED_ERROR;
      continue;
    }
    known ??= await readChannelRows(save.ctx.channelId).catch(() => null);
    const present = known && new Set(known.map((row) => row.Id));
    const place = present && placeOf(save, placing, present);
    // Nothing says where it goes any more, so it stays where it is.
    if (present && id !== null && present.has(id) && !place) {
      one.error = ABOVE_GONE_ERROR;
      continue;
    }
    const others = new Set(waiting);
    if (place && inPlace(save, known!, place, others)) {
      placed.add(one);
      continue;
    }
    const had = { wrote: one.wrote, error: one.error };
    const there = await attempt(save, one, async () => placeRow(save, placing, others, await readChannelRows(save.ctx.channelId)));
    known = null;
    if (there) {
      placed.add(one);
      if (!move) one.error = had.error;
    } else if (!move) {
      if (one.error !== OUT_OF_TIME_ERROR) one.error = NOT_PLACED_ERROR;
    }
    if (!move) one.wrote = had.wrote;
  }
}

async function writeDeletes(save: Save): Promise<void> {
  for (const deleted of save.deletes) {
    if (deleted.done || !save.rows.some((row) => row.Id === deleted.itemId)) continue;
    // A row already gone is left out of the delete, so this is safe to send again.
    deleted.ok = await attempt(save, deleted, async () => (await bulkWrite(save.ctx, [], [deleted.itemId], save.guard)).ok);
  }
}

interface Outcome {
  /** Real ids of the rows and headings stored whole. A row only begun is left to be sent again. */
  ids: Record<string, number>;
  entries: V3ChangeEntryInput[];
  /** What the entries cover, for the version's record of this Save. */
  done: Record<string, string>;
  changes: DraftApplyChange[];
  items: DraftItemResult[];
}

/** A deleted row as it was: from the read before the delete, else from what the draft loaded. */
function restoreOf(save: Save, itemId: number, baseFields: Record<string, string>): ActivitySnapshot {
  const row = save.rows.find((one) => one.Id === itemId);
  if (row) return snapshotOf(row, save.rows);
  const { [TITLE_FIELD_KEY]: title = '', [DURATION_FIELD_KEY]: duration, [SONG_FIELD_KEY]: song, ...attributeValues } = baseFields;
  const position = Math.max(save.input.baseOrder.indexOf(itemId), 0);
  return {
    title,
    durationMinutes: Number(duration) || 0,
    songItemId: Number(song) || null,
    attributeValues: Object.fromEntries(Object.entries(attributeValues).filter(([, value]) => value)),
    afterItemId: position > 0 ? save.input.baseOrder[position - 1] : null,
    position,
  };
}

/**
 * What Rock holds after the writes: the state of each item, the entries of this Save's version and the
 * changes for the Apply list. An item an earlier send stored without recording it is recorded now.
 */
async function outcomeOf(save: Save, final: RockItem[] | null, placed: ReadonlySet<Item>): Promise<Outcome> {
  const { input, ctx } = save;
  const byId = new Map((final ?? []).map((row) => [row.Id, row]));
  const first = new Map(save.rows.map((row) => [row.Id, row]));
  const changeLog = save.log;
  const out: Outcome = { ids: {}, entries: [], done: {}, changes: [], items: [] };
  const made: DraftApplyChange[] = [];
  const deleted: DraftApplyChange[] = [];
  const titleOf = (id: number, fallback = '') => plain(itemTitle(byId.get(id) ?? first.get(id) ?? { Id: id, ContentChannelId: ctx.channelId, Title: fallback }));
  const report = (one: Item, stored: boolean) => {
    const state: DraftItemState = one.state ?? (stored ? 'stored' : 'not-stored');
    out.items.push({ target: one.target, state, ...(state === 'stored' || !one.error ? {} : { error: one.error }) });
    return state === 'stored';
  };
  /** A row or heading not yet in its place is not marked done, so the next send places it. */
  const record = (one: Item, entry: V3ChangeEntryInput, complete = true) => {
    if (one.done) return;
    out.entries.push(entry);
    if (complete) out.done[one.name] = one.print;
  };
  const wasRecorded = (itemId: number, side: 'beforeValue' | 'afterValue') =>
    changeLog.some((e) => e.itemId === itemId && e.fieldKey === 'activity' && e[side] === null);

  /** One cell that holds its new value. `before` is null when this send did not have to write it. */
  const cell = (one: Item, itemId: number, kind: PlanFieldKind, key: string, base: string | null, value: string, before: string | null, complete = true) => {
    const row = byId.get(itemId);
    const after = row ? storedValue(row, kind, key).display : value;
    const was = before ?? base ?? '';
    // A key kept across a song change is recorded too: putting the version back changes the song, which clears it.
    const keptWithSong = kind === 'songKeys' && after !== '' && save.fields.some((f) => f.itemId === itemId && f.kind === 'song' && f.before !== null && f.ok);
    if (fieldValuesEqual(kind, was, after) && !keptWithSong) return;
    const title = titleOf(itemId);
    // Stored by an earlier send and changed by someone since: theirs is no change of this Save's, to undo or to apply.
    if (!row || holds(row, kind, key, value)) out.changes.push({ kind: 'field', itemId, field: key, fieldKind: kind, before: was, after, title });
    const last = changeLog.find((e) => e.itemId === itemId && e.fieldKey === key);
    const theirs =
      before === null &&
      last &&
      fieldValuesEqual(kind, last.afterValue, value) &&
      (last.actorPersonId !== ctx.actor.personId || fieldValuesEqual(kind, last.beforeValue, base));
    if (!theirs) record(one, { itemId, fieldKey: key, beforeValue: was, afterValue: after, itemLabel: title }, complete);
  };

  for (const field of save.fields) {
    const row = byId.get(field.itemId);
    const landed = field.before === null ? true : field.ok;
    const stored = field.done || field.unchanged || (final ? Boolean(row && holds(row, field.kind, field.key, field.value)) : landed);
    if (report(field, stored) && !field.unchanged) cell(field, field.itemId, field.kind, field.key, field.base, field.value, field.before);
  }
  // A key a song change took with it, unless a key this Save names was stored over it.
  const isStored = (one: Item) => out.items.find((result) => result.target === one.target)?.state === 'stored';
  for (const [itemId, keys] of save.clearedKeys) {
    const song = save.fields.find((field) => field.itemId === itemId && field.kind === 'song');
    const named = save.fields.find((field) => field.itemId === itemId && field.kind === 'songKeys');
    if (!song || (named && isStored(named))) continue;
    const row = byId.get(itemId);
    const after = row ? storedRaw(row, SONG_KEYS_FIELD_KEY) : '';
    if (after === keys) continue;
    const title = titleOf(itemId);
    out.changes.push({ kind: 'field', itemId, field: SONG_KEYS_FIELD_KEY, fieldKind: 'songKeys', before: keys, after, title });
    // A song that is not stored is not marked done by its key, so the next send still writes it.
    record(song, { itemId, fieldKey: SONG_KEYS_FIELD_KEY, beforeValue: keys, afterValue: after, itemLabel: title }, isStored(song));
  }

  for (const row of save.newRows) {
    const found = row.id === null ? undefined : byId.get(row.id);
    const whole = row.done || row.made || found?.ForeignKey === row.marker;
    const stored = report(row, whole && placed.has(row));
    if (!whole || row.id === null) continue;
    out.ids[row.ref] = row.id;
    made.push({ kind: 'made', itemId: row.id });
    if (wasRecorded(row.id, 'beforeValue')) continue;
    const content = contentOf(row.row);
    const label = plain(content.title);
    const summary = `Added ${noun(content.attributeValues[SECTION_FIELD_KEY])} "${label}"`;
    record(row, { itemId: row.id, fieldKey: 'activity', beforeValue: null, afterValue: label, summary }, stored);
  }

  for (const group of save.groups) {
    const { groupId, insert, remove } = group.group;
    const written = group.done || group.ok;
    const complete = written && (!insert || placed.has(group));
    report(group, complete);
    if (!written) continue;
    const id = save.ids.get(groupId);
    if (insert && id !== undefined) {
      out.ids[groupId] = id;
      made.push({ kind: 'made', itemId: id });
      const label = plain(insert.title);
      const summary = `Added section "${label}"`;
      if (!wasRecorded(id, 'beforeValue')) record(group, { itemId: id, fieldKey: 'activity', beforeValue: null, afterValue: label, summary }, complete);
    }
    for (const one of group.cells) {
      const itemId = resolve(save, one.itemId);
      // A cell of a row this draft makes was written here, over what the draft made the row with.
      const before = typeof one.itemId === 'string' ? one.baseValue ?? '' : one.before;
      const kind = one.field === SECTION_FIELD_KEY ? 'section' : 'duration';
      if (itemId !== null) cell(group, itemId, kind, one.field, one.baseValue, one.value, before, complete);
    }
    if (remove) {
      const restore = restoreOf(save, remove.itemId, remove.baseFields);
      const label = titleOf(remove.itemId, remove.baseFields[TITLE_FIELD_KEY]);
      deleted.push({ kind: 'deleted', itemId: remove.itemId, title: label, restore });
      if (!wasRecorded(remove.itemId, 'afterValue')) {
        record(group, { itemId: remove.itemId, fieldKey: 'activity', beforeValue: label, afterValue: null, summary: `Removed section "${label}"` }, complete);
      }
    }
  }

  for (const move of save.moves) {
    if (!report(move, placed.has(move))) continue;
    const anchor = move.after === null ? null : resolve(save, move.after);
    const from = input.baseOrder.indexOf(move.itemId);
    if (from >= 0 && anchor === (from > 0 ? input.baseOrder[from - 1] : null)) continue;
    // Up or down among the rows both orders have.
    const now = final ? orderedIds(final.map((row) => ({ id: row.Id, order: row.Order ?? 0 })), input.baseOrder).filter((id) => input.baseOrder.includes(id)) : [];
    const was = input.baseOrder.filter((id) => now.includes(id));
    const up = final ? now.indexOf(move.itemId) < was.indexOf(move.itemId) : anchor === null || input.baseOrder.indexOf(anchor) < from;
    const direction = up ? 'up' : 'down';
    const last = changeLog.find((e) => e.itemId === move.itemId && e.fieldKey === 'order');
    if (!move.wrote && last && last.actorPersonId !== ctx.actor.personId && last.afterValue === direction) continue;
    record(move, { itemId: move.itemId, fieldKey: 'order', beforeValue: null, afterValue: direction, summary: `Moved "${titleOf(move.itemId)}" ${direction}` });
  }

  for (const gone of save.deletes) {
    const absent = final ? !byId.has(gone.itemId) : gone.ok || !first.has(gone.itemId);
    if (!report(gone, gone.done || absent)) continue;
    const restore = restoreOf(save, gone.itemId, gone.baseFields);
    const label = titleOf(gone.itemId, gone.baseFields[TITLE_FIELD_KEY]);
    deleted.push({ kind: 'deleted', itemId: gone.itemId, title: label, restore });
    if (wasRecorded(gone.itemId, 'afterValue')) continue;
    const summary = `Deleted ${noun(restore.attributeValues[SECTION_FIELD_KEY])} "${label}"`;
    record(gone, { itemId: gone.itemId, fieldKey: 'activity', beforeValue: label, afterValue: null, summary });
  }

  // A made row first and a delete last, as the list takes them.
  out.changes = [...made, ...out.changes, ...deleted];
  return out;
}

/** Records the one version of this send. An append whose answer was lost is looked for before it is sent again. */
async function record(save: Save, outcome: Outcome): Promise<PlanHistoryOutcome> {
  if (outcome.entries.length === 0) return { recorded: false, reason: 'unchanged' };
  const { ctx, input } = save;
  const send = randomUUID();
  const snapshot = { saveKey: input.saveKey, send, done: outcome.done, ids: Object.fromEntries(save.ids) };
  const history = await recordPlanChanges(ctx, outcome.entries, snapshot);
  if (history.recorded || history.reason !== 'error') return history;
  const landed = (await readRecorded(ctx.channelId, input.saveKey)).sends.has(send);
  return landed ? { recorded: true } : recordPlanChanges(ctx, outcome.entries, snapshot);
}

async function runLocked(save: Save): Promise<SaveDraftResult> {
  await check(save);
  const ordered = inAnchorOrder(save);
  if (save.conflicts.length > 0) {
    return {
      status: 'review',
      items: itemsOf(save).map((one) => ({ target: one.target, state: one.state ?? (one.done ? 'stored' : 'not-stored') })),
      conflicts: save.conflicts,
      newIds: Object.fromEntries(save.ids),
      changes: [],
      history: { recorded: false, reason: 'unchanged' },
    };
  }

  const placed = new Set<Item>();
  try {
    await writeFields(save);
    await writeRows(save, ordered);
    await writeGroups(save);
    await writeMoves(save, goneLast(save, ordered, new Set(save.rows.map((row) => row.Id))), placed);
    await writeDeletes(save);
  } finally {
    invalidatePlanCache(save.ctx.channelId);
  }

  const final = await readChannelRows(save.ctx.channelId).catch(() => null);
  const outcome = await outcomeOf(save, final, placed);
  return {
    status: outcome.items.every((one) => one.state === 'stored') ? 'saved' : 'partial',
    items: outcome.items,
    conflicts: save.conflicts,
    newIds: outcome.ids,
    changes: outcome.changes,
    history: await record(save, outcome),
  };
}

/** Every cell this Save writes, or could lose, in one order for all callers. */
function cellsToLock(input: SaveDraftInput, columns: readonly DynamicAttributeColumn[]) {
  const cells = [
    ...input.fields.flatMap(({ itemId, field }) => {
      const key = canonicalFieldKey(field);
      // A song save may clear the key, so the key's cell is held with the song's.
      return (key === SONG_FIELD_KEY ? [key, SONG_KEYS_FIELD_KEY] : [key]).map((one) => ({ itemId, key: one }));
    }),
    ...input.groups.flatMap((group) => group.fields.flatMap(({ itemId, field }) => (typeof itemId === 'number' ? [{ itemId, key: field }] : []))),
    ...[...input.deletes, ...input.groups.flatMap((group) => group.remove ?? [])].flatMap(({ itemId }) => cellsOf({ fields: [], remove: { itemId } }, columns)),
  ];
  return cells.sort((a, b) => a.itemId - b.itemId || a.key.localeCompare(b.key));
}

/** The Save, for a caller already through the edit gate. */
export async function runSaveDraft(ctx: PlanWriteContext, input: SaveDraftInput): Promise<SaveDraftResult> {
  const started = Date.now();
  // One section change or Save at a time on a runsheet, so a request sent twice at once adds no second row.
  const channelLock = await acquireFieldLock(ctx.channelId, 0, 'section-change');
  if (!channelLock) return failure('rock-error', FIELD_BUSY_ERROR);
  const locks = new Map<string, FieldLock>();
  try {
    const channel = await readChannelInfo(ctx.channelId);
    if (!channel) return failure('rock-error', SAVE_FAILED_ERROR);
    const columns = await readItemColumns(ctx.channelId, channel.typeId);

    // Some at a time: a Save that deletes dozens of rows holds hundreds of cells. The runsheet's own lock is held, so
    // no other Save asks for them; a delete applied from another service gives up after its short wait.
    const cells = [...new Map(cellsToLock(input, columns).map((cell) => [`${cell.itemId}:${cell.key}`, cell])).entries()];
    for (let at = 0; at < cells.length; at += LOCKS_AT_ONCE) {
      const taken = await Promise.allSettled(
        cells.slice(at, at + LOCKS_AT_ONCE).map(async ([id, { itemId, key }]) => {
          const lock = await acquireFieldLock(ctx.channelId, itemId, key);
          if (lock) locks.set(id, lock);
          return lock !== null;
        }),
      );
      // Every one has answered by now, so a lock taken beside one that failed is given back too.
      for (const one of taken) {
        if (one.status === 'rejected') throw one.reason;
        if (!one.value) return failure('rock-error', FIELD_BUSY_ERROR);
      }
    }

    let cellsRenewedAt = 0;
    const inTime = () => Date.now() - started < SAVE_TIME_BUDGET_MS;
    const rows = await readChannelRows(ctx.channelId);
    const recorded = await readRecorded(ctx.channelId, input.saveKey);
    const save: Save = {
      ctx,
      input,
      columns,
      rows,
      ...buildItems(input, columns, recorded),
      conflicts: [],
      ids: new Map(recorded.ids),
      channelLock,
      locks,
      inTime,
      guard: async () => {
        if (!inTime()) throw new Halted(OUT_OF_TIME_ERROR);
        // A cell's lock renewed moments ago outlasts the write by far, and there can be hundreds of them.
        const cellsToo = Date.now() - cellsRenewedAt >= CELLS_RENEW_MS;
        const asked = Date.now();
        const held = await Promise.all([channelLock, ...(cellsToo ? locks.values() : [])].map((lock) => lock.renew()));
        if (held.includes(false)) throw new Halted(FIELD_BUSY_ERROR);
        if (cellsToo) cellsRenewedAt = asked;
      },
      log: await readLog(ctx.channelId),
      clearedKeys: new Map(),
    };
    return await runLocked(save);
  } catch (error) {
    if (error instanceof Refused) return { ...failure(error.reason, error.message), ...(error.target ? { target: error.target } : {}) };
    throw error;
  } finally {
    await Promise.all([...locks.values()].map((release) => release()));
    await channelLock();
  }
}
