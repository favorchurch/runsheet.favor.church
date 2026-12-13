import 'server-only';

import { htmlToPlainText } from '@/lib/richText';
import { serverLog } from '@/lib/serverLog';
import {
  canonicalFieldKey,
  fieldValuesEqual,
  findDisallowedMarkup,
  isRosterRow,
  MAX_DURATION_MINUTES,
  normalizeDuration,
  planInsertAt,
  planMove,
  resolveFieldKind,
  sortRows,
  validateFieldValue,
} from '@/lib/v3/plan';
import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type ActivityActionResult,
  type ActivitySnapshot,
  type DeleteActivityResult,
  type LastEditor,
  type MoveDirection,
  type PlanActionFailure,
  type PlanFieldKind,
  type PlanHistoryOutcome,
  type SaveFieldInput,
  type SaveFieldResult,
} from '@/lib/v3/plan/types';
import type { V3ChangeEntryInput, V3StoreActor } from '@/lib/v3/store/types';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { isRockNotFound } from '@/server-actions/runsheetAuthorization';
import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { appendChannelChanges, fetchChannelChangeLog } from '@/server-actions/v3/internal/storeRepository';
import type { DynamicAttributeColumn, RunsheetItemRow } from '@/types/Runsheet';

const log = serverLog('v3Plan');

/** Rock's `ContentChannelItem` entity type, used to find item attributes. */
const CONTENT_CHANNEL_ITEM_ENTITY_TYPE_ID = 208;
/** Read straight from Rock, never from a cache: concurrency checks need the live value. */
const NO_CACHE = true;
/** Same wording as rockBulkSaveRunsheetItems so both write paths deny alike. */
export const INVALID_ITEM_ERROR = 'One or more runsheet items are not part of this runsheet.';
const DELETED_ITEM_ERROR = 'This activity was deleted.';
const SAVE_FAILED_ERROR = 'Failed to save changes to Rock.';
const NEW_ROW_CLIENT_ID = 'v3-new-activity';
/** How far back saveField looks in the change log to name the last editor of a field. */
const LAST_EDITOR_LOOKBACK = 500;

/** The caller, already through the shared edit gate for this channel. */
export interface PlanWriteContext {
  channelId: number;
  actor: V3StoreActor;
}

interface RockAttributeEntry {
  Value?: string | null;
  PersistedTextValue?: string | null;
  ValueFormatted?: string | null;
}

interface RockItem {
  Id: number;
  ContentChannelId: number;
  ContentChannelTypeId?: number;
  Title?: string | null;
  Order?: number | null;
  AttributeValues?: Record<string, RockAttributeEntry>;
}

export function failure(reason: PlanActionFailure['reason'], error: string): PlanActionFailure {
  return { status: 'failed', reason, error };
}

/**
 * The shared edit gate (assertRunsheetEditAccess through the V3 wrapper). A viewer, a caller
 * outside the runsheet's campus, or a missing runsheet never reaches a Rock read or write.
 */
export async function gateEdit(
  channelId: number,
): Promise<{ ok: true; ctx: PlanWriteContext } | { ok: false; failure: PlanActionFailure }> {
  const access = await requireV3ChannelEditAccess(channelId);
  if (!access.allowed) {
    return { ok: false, failure: failure(access.notFound ? 'not-found' : 'unauthorized', access.error) };
  }
  return { ok: true, ctx: { channelId, actor: access.actor } };
}

async function readItem(itemId: number): Promise<RockItem | null> {
  try {
    return (await rockGet(`/ContentChannelItems/${itemId}`, { loadAttributes: 'simple' }, NO_CACHE)) as RockItem | null;
  } catch (error) {
    if (isRockNotFound(error)) return null;
    throw error;
  }
}

async function readChannelRows(channelId: number): Promise<RockItem[]> {
  const rows = (await rockGet(
    '/ContentChannelItems',
    { $filter: `ContentChannelId eq ${channelId}`, $orderby: 'Order asc', $top: 5000, loadAttributes: 'simple' },
    NO_CACHE,
  )) as RockItem[] | null;
  return (rows || []).filter((row) => Number.isSafeInteger(row?.Id) && row.Id > 0);
}

async function readItemColumns(channelId: number, contentChannelTypeId: number | undefined): Promise<DynamicAttributeColumn[]> {
  const qualifiers = [`(EntityTypeQualifierColumn eq 'ContentChannelId' and EntityTypeQualifierValue eq '${channelId}')`];
  if (contentChannelTypeId) {
    qualifiers.push(
      `(EntityTypeQualifierColumn eq 'ContentChannelTypeId' and EntityTypeQualifierValue eq '${contentChannelTypeId}')`,
    );
  }
  const attrs = (await rockGet(
    '/Attributes',
    { $filter: `EntityTypeId eq ${CONTENT_CHANNEL_ITEM_ENTITY_TYPE_ID} and (${qualifiers.join(' or ')})` },
    NO_CACHE,
  )) as Array<{ Id: number; Key: string; Name: string; FieldTypeId?: number }> | null;
  return (attrs || []).map((attr) => ({ id: attr.Id, key: attr.Key, name: attr.Name, fieldTypeId: attr.FieldTypeId }));
}

/**
 * The item, but only when it belongs to this channel: the same item-id-belongs-to-channel rule
 * rockBulkSaveRunsheetItems applies, checked before any of the item's values are read or returned.
 */
async function resolveOwnedItem(channelId: number, itemId: number): Promise<RockItem | PlanActionFailure> {
  const item = await readItem(itemId);
  if (!item) return failure('not-found', DELETED_ITEM_ERROR);
  if (item.ContentChannelId !== channelId) return failure('invalid', INVALID_ITEM_ERROR);
  return item;
}

function isFailure(value: unknown): value is PlanActionFailure {
  return typeof value === 'object' && value !== null && (value as PlanActionFailure).status === 'failed';
}

function rawValue(item: RockItem, key: string): string {
  const entry = item.AttributeValues?.[key];
  if (typeof entry?.Value === 'string') return entry.Value;
  return entry?.PersistedTextValue || entry?.ValueFormatted || '';
}

function looksLikePersonKey(value: string): boolean {
  return /^\d+$/.test(value) || /^[0-9a-fA-F-]{32,36}$/.test(value);
}

function itemTitle(item: RockItem): string {
  return rawValue(item, TITLE_FIELD_KEY) || item.Title || '';
}

/**
 * A field's live value: `display` is what a person sees, `candidates` every stored form a client
 * may have loaded (a person cell holds an alias GUID in Value and the readable name beside it).
 */
function storedValue(item: RockItem, kind: PlanFieldKind, key: string): { display: string; candidates: string[] } {
  if (kind === 'title') {
    const title = itemTitle(item);
    return { display: title, candidates: [title] };
  }
  if (kind === 'person') {
    const entry = item.AttributeValues?.[key];
    const value = typeof entry?.Value === 'string' ? entry.Value : '';
    const text = entry?.PersistedTextValue || '';
    const display = value && !looksLikePersonKey(value.trim()) ? value : text || value;
    return { display, candidates: [value, text].filter((candidate, i) => i === 0 || candidate) };
  }
  const value = rawValue(item, key);
  return { display: value, candidates: [value] };
}

function rowFor(item: RockItem): Pick<RunsheetItemRow, 'id' | 'title' | 'order' | 'duration' | 'attributeValues'> {
  return {
    id: item.Id,
    title: itemTitle(item),
    order: item.Order ?? 0,
    duration: normalizeDuration(rawValue(item, DURATION_FIELD_KEY)),
    attributeValues: {},
  };
}

/** A row that tells rockBulkSaveRunsheetItems to write exactly one field of an existing item. */
function singleFieldRow(item: RockItem, kind: PlanFieldKind, key: string, value: string): RunsheetItemRow {
  const row: RunsheetItemRow = { ...rowFor(item), changedKeys: [key] };
  if (kind === 'title') {
    row.title = value;
    row.attributeValues = { [TITLE_FIELD_KEY]: value };
  } else if (kind === 'duration') {
    row.duration = Number(value.trim());
  } else if (kind === 'song') {
    row.songItemId = value.trim() ? Number(value.trim()) : null;
  } else {
    row.attributeValues = { [key]: value };
  }
  return row;
}

function orderOnlyRow(item: RockItem, order: number): RunsheetItemRow {
  return { ...rowFor(item), order, changedKeys: ['order'] };
}

/** Records a change set in the V3 store. Never throws: the Rock write has already happened. */
export async function recordPlanChanges(ctx: PlanWriteContext, entries: V3ChangeEntryInput[]): Promise<PlanHistoryOutcome> {
  const config = getV3StoreConfig();
  if (!config) return { recorded: false, reason: 'unconfigured' };
  try {
    const result = await appendChannelChanges(config, { channelId: ctx.channelId, actor: ctx.actor, entries });
    return { recorded: true, revision: result.revision };
  } catch (error) {
    log.warn('Rock write succeeded, but recording the V3 change set failed:', error instanceof Error ? error.message : error);
    return { recorded: false, reason: 'error' };
  }
}

/** Who last changed this field, from the V3 change log (Rock only knows the API user). */
async function findLastEditor(channelId: number, itemId: number, key: string): Promise<LastEditor | null> {
  const config = getV3StoreConfig();
  if (!config) return null;
  try {
    const entries = await fetchChannelChangeLog(config, channelId, { limit: LAST_EDITOR_LOOKBACK });
    const entry = entries.find((e) => e.itemId === itemId && e.fieldKey === key);
    return entry ? { personId: entry.actorPersonId, displayName: entry.actorDisplayName, changedAt: entry.changedAt } : null;
  } catch (error) {
    log.warn('Could not read the V3 change log for a conflict:', error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Writes through rockBulkSaveRunsheetItems, which re-applies the edit gate and the
 * item-belongs-to-channel check, so the V3 path cannot write anything the classic editor could not.
 */
async function bulkWrite(
  ctx: PlanWriteContext,
  items: RunsheetItemRow[],
  deletedItemIds: number[] = [],
): Promise<{ ok: true; createdId?: number } | { ok: false; failure: PlanActionFailure }> {
  const result = await rockBulkSaveRunsheetItems(ctx.channelId, items, deletedItemIds);
  if (!result.success) {
    return { ok: false, failure: failure('rock-error', result.error || SAVE_FAILED_ERROR) };
  }

  // rockBulkSaveRunsheetItems recreates a row that vanished from Rock since it was read (the
  // classic editor wants that). Here it would resurrect a row another editor just deleted, so undo it.
  const recreated = (result.results ?? []).filter(
    (r) => typeof r.clientId === 'number' && typeof r.rockId === 'number' && r.rockId !== r.clientId,
  );
  if (recreated.length > 0) {
    await rockBulkSaveRunsheetItems(ctx.channelId, [], recreated.map((r) => r.rockId as number));
    return { ok: false, failure: failure('not-found', DELETED_ITEM_ERROR) };
  }

  const created = result.results?.find((r) => r.clientId === NEW_ROW_CLIENT_ID)?.rockId;
  return { ok: true, createdId: created };
}

/** Field-level optimistic concurrency: writes only when Rock still holds the value the client loaded. */
export async function runSaveField(ctx: PlanWriteContext, input: Omit<SaveFieldInput, 'channelId'>): Promise<SaveFieldResult> {
  const key = canonicalFieldKey(input.field);
  const owned = await resolveOwnedItem(ctx.channelId, input.itemId);
  if (isFailure(owned)) return owned;
  const item = owned;

  const columns = await readItemColumns(ctx.channelId, item.ContentChannelTypeId);
  const kind = resolveFieldKind(key, columns);
  if (!kind || (kind === 'song' && !columns.some((col) => col.key === SONG_FIELD_KEY))) {
    return failure('invalid', 'This field cannot be edited.');
  }

  const invalid = validateFieldValue(kind, input.value);
  if (invalid) return failure('rejected', invalid);

  const current = storedValue(item, kind, key);
  const baseMatches = current.candidates.some((candidate) => fieldValuesEqual(kind, input.baseValue, candidate));
  if (!baseMatches) {
    // Someone else already made this exact change: nothing to write and nothing to resolve.
    if (fieldValuesEqual(kind, input.value, current.display)) {
      return { status: 'saved', itemId: item.Id, field: key, value: current.display, history: { recorded: false, reason: 'unchanged' } };
    }
    return {
      status: 'conflict',
      itemId: item.Id,
      field: key,
      theirs: current.display,
      by: await findLastEditor(ctx.channelId, item.Id, key),
    };
  }

  const write = await bulkWrite(ctx, [singleFieldRow(item, kind, key, input.value)]);
  if (!write.ok) return write.failure;

  const readBack = await readItem(item.Id);
  if (!readBack) return failure('not-found', DELETED_ITEM_ERROR);
  const saved = storedValue(readBack, kind, key);

  const history = fieldValuesEqual(kind, current.display, saved.display)
    ? ({ recorded: false, reason: 'unchanged' } as const)
    : await recordPlanChanges(ctx, [
        {
          itemId: item.Id,
          fieldKey: key,
          beforeValue: current.display,
          afterValue: saved.display,
          itemLabel: htmlToPlainText(itemTitle(readBack)),
        },
      ]);

  return { status: 'saved', itemId: item.Id, field: key, value: saved.display, history };
}

function validateNewActivity(title: string, durationMinutes: number): PlanActionFailure | null {
  const titleError = validateFieldValue('title', title);
  if (titleError) return failure('rejected', titleError);
  if (!Number.isFinite(durationMinutes) || durationMinutes < 0 || durationMinutes > MAX_DURATION_MINUTES) {
    return failure('rejected', 'Duration must be a number of minutes between 0 and 1440.');
  }
  return null;
}

/** Inserts a new row at `index` among the sorted rows, moving later rows down as needed. */
async function insertRow(
  ctx: PlanWriteContext,
  rows: RockItem[],
  index: number,
  draft: { title: string; durationMinutes: number; songItemId?: number | null; attributeValues?: Record<string, string> },
): Promise<{ ok: true; itemId: number } | { ok: false; failure: PlanActionFailure }> {
  const sorted = sortRows(rows.map((row) => ({ id: row.Id, order: row.Order ?? 0, row })));
  const { order, updates } = planInsertAt(sorted, index);
  const byId = new Map(rows.map((row) => [row.Id, row]));

  const newRow: RunsheetItemRow = {
    id: NEW_ROW_CLIENT_ID,
    isNew: true,
    title: draft.title,
    order,
    duration: draft.durationMinutes,
    songItemId: draft.songItemId ?? null,
    attributeValues: { ...(draft.attributeValues ?? {}), [TITLE_FIELD_KEY]: draft.title },
  };
  const shifted = updates.map((update) => orderOnlyRow(byId.get(update.id)!, update.order));

  const write = await bulkWrite(ctx, [...shifted, newRow]);
  if (!write.ok) return write;
  if (!write.createdId) return { ok: false, failure: failure('rock-error', SAVE_FAILED_ERROR) };
  return { ok: true, itemId: write.createdId };
}

function positionOf(rows: RockItem[], itemId: number): number {
  return sortRows(rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 }))).findIndex((row) => row.id === itemId);
}

export async function runAddActivity(
  ctx: PlanWriteContext,
  input: { afterItemId?: number | null; title: string; durationMinutes?: number },
): Promise<ActivityActionResult> {
  const durationMinutes = input.durationMinutes ?? 0;
  const invalid = validateNewActivity(input.title, durationMinutes);
  if (invalid) return invalid;

  const rows = await readChannelRows(ctx.channelId);
  let index = rows.length;
  if (input.afterItemId === null) index = 0;
  else if (input.afterItemId !== undefined) {
    // An anchor someone else deleted (or that is not on this runsheet) appends rather than losing the new activity.
    const anchor = positionOf(rows, input.afterItemId);
    if (anchor >= 0) index = anchor + 1;
  }

  const inserted = await insertRow(ctx, rows, index, { title: input.title, durationMinutes });
  if (!inserted.ok) return inserted.failure;

  const label = htmlToPlainText(input.title);
  const history = await recordPlanChanges(ctx, [
    { itemId: inserted.itemId, fieldKey: 'activity', beforeValue: null, afterValue: label, summary: `Added activity "${label}"` },
  ]);
  return { status: 'saved', itemId: inserted.itemId, history };
}

export async function runMoveActivity(
  ctx: PlanWriteContext,
  input: { itemId: number; direction: MoveDirection },
): Promise<ActivityActionResult> {
  const owned = await resolveOwnedItem(ctx.channelId, input.itemId);
  if (isFailure(owned)) return owned;

  const rows = await readChannelRows(ctx.channelId);
  const rosterIds = new Set(rows.filter((row) => isRosterRow({ title: row.Title })).map((row) => row.Id));
  const updates = planMove(
    rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 })),
    input.itemId,
    input.direction,
    (row) => !rosterIds.has(row.id),
  );
  if (!updates || updates.length === 0) {
    return { status: 'saved', itemId: input.itemId, history: { recorded: false, reason: 'unchanged' } };
  }

  const byId = new Map(rows.map((row) => [row.Id, row]));
  const write = await bulkWrite(ctx, updates.map((update) => orderOnlyRow(byId.get(update.id)!, update.order)));
  if (!write.ok) return write.failure;

  const label = htmlToPlainText(itemTitle(owned));
  const history = await recordPlanChanges(ctx, [
    { itemId: input.itemId, fieldKey: 'order', beforeValue: null, afterValue: input.direction, summary: `Moved "${label}" ${input.direction}` },
  ]);
  return { status: 'saved', itemId: input.itemId, history };
}

function snapshotOf(item: RockItem, rows: RockItem[]): ActivitySnapshot {
  const sorted = sortRows(rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 })));
  const position = sorted.findIndex((row) => row.id === item.Id);
  const attributeValues: Record<string, string> = {};
  for (const key of Object.keys(item.AttributeValues ?? {})) {
    if (key === DURATION_FIELD_KEY || key === SONG_FIELD_KEY) continue;
    const value = rawValue(item, key);
    if (value) attributeValues[key] = value;
  }
  const song = Number(rawValue(item, SONG_FIELD_KEY));
  return {
    title: itemTitle(item),
    durationMinutes: normalizeDuration(rawValue(item, DURATION_FIELD_KEY)),
    songItemId: Number.isSafeInteger(song) && song > 0 ? song : null,
    attributeValues,
    afterItemId: position > 0 ? sorted[position - 1].id : null,
    position: Math.max(position, 0),
  };
}

export async function runDuplicateActivity(ctx: PlanWriteContext, input: { itemId: number }): Promise<ActivityActionResult> {
  const owned = await resolveOwnedItem(ctx.channelId, input.itemId);
  if (isFailure(owned)) return owned;

  const rows = await readChannelRows(ctx.channelId);
  const source = snapshotOf(owned, rows);
  // The copy is a new row, not a sibling of the original in other runsheets.
  const { SIBLINGKEY: _lineage, ...attributeValues } = source.attributeValues;
  const inserted = await insertRow(ctx, rows, positionOf(rows, owned.Id) + 1, { ...source, attributeValues });
  if (!inserted.ok) return inserted.failure;

  const label = htmlToPlainText(source.title);
  const history = await recordPlanChanges(ctx, [
    { itemId: inserted.itemId, fieldKey: 'activity', beforeValue: null, afterValue: label, summary: `Duplicated activity "${label}"` },
  ]);
  return { status: 'saved', itemId: inserted.itemId, history };
}

export async function runDeleteActivity(ctx: PlanWriteContext, input: { itemId: number }): Promise<DeleteActivityResult> {
  const owned = await resolveOwnedItem(ctx.channelId, input.itemId);
  if (isFailure(owned)) return owned;

  const rows = await readChannelRows(ctx.channelId);
  const restore = snapshotOf(owned, rows);
  const write = await bulkWrite(ctx, [], [owned.Id]);
  if (!write.ok) return write.failure;

  const label = htmlToPlainText(restore.title);
  const history = await recordPlanChanges(ctx, [
    { itemId: owned.Id, fieldKey: 'activity', beforeValue: label, afterValue: null, summary: `Deleted activity "${label}"` },
  ]);
  return { status: 'saved', itemId: owned.Id, restore, history };
}

export async function runRestoreActivity(ctx: PlanWriteContext, snapshot: ActivitySnapshot): Promise<ActivityActionResult> {
  const invalid = validateNewActivity(snapshot.title, snapshot.durationMinutes);
  if (invalid) return invalid;
  for (const [key, value] of Object.entries(snapshot.attributeValues)) {
    const markup = findDisallowedMarkup(value);
    if (markup) return failure('rejected', `${key}: rich text was not sanitised: ${markup}.`);
  }

  const rows = await readChannelRows(ctx.channelId);
  let index = Math.min(snapshot.position, rows.length);
  if (snapshot.afterItemId === null) index = 0;
  else {
    const anchor = positionOf(rows, snapshot.afterItemId);
    if (anchor >= 0) index = anchor + 1;
  }

  const inserted = await insertRow(ctx, rows, index, snapshot);
  if (!inserted.ok) return inserted.failure;

  const label = htmlToPlainText(snapshot.title);
  const history = await recordPlanChanges(ctx, [
    { itemId: inserted.itemId, fieldKey: 'activity', beforeValue: null, afterValue: label, summary: `Restored activity "${label}"` },
  ]);
  return { status: 'saved', itemId: inserted.itemId, history };
}
