import 'server-only';

import type { CallerWrite } from '@/auth0-hooks/server/callerSession';
import { callerRefusal } from './callerRefusal';
import { acquireFieldLock, type FieldLock } from '@/lib/v3/fieldLock';
import { htmlToPlainText } from '@/lib/richText';
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import type { CopyRowIdentity } from '@/v3/actions/copyRows';
import { assertAskedChannel } from '@/lib/rockChannelAnswer';
import { serverLog } from '@/lib/serverLog';
import { APPLY_DELETE_FIELD_KEY } from '@/lib/v3/apply/types';
import { durationToStored } from '@/lib/v3/plan/duration';
import { isStoredSection, parseSection, SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { putSongKeyBack, songNumber } from '@/server-actions/v3/internal/songKeys';
import { endsTooEarly, endTooEarlyError } from '@/lib/v3/sections/change/timing';
import { invalidatePlanCache } from '@/server-actions/v3/internal/planCache';
import { resolvePersonNames } from '@/server-actions/v3/internal/sharedPlanSource';
import {
  canonicalFieldKey,
  fieldValuesEqual,
  findDisallowedMarkup,
  isRosterRow,
  MAX_DURATION_MINUTES,
  normalizeDuration,
  planInsertAt,
  planMove,
  type OrderUpdate,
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
  type MoveDirection,
  type PlanActionFailure,
  type PlanFieldKind,
  type PlanHistoryOutcome,
  type SaveFieldInput,
  type SaveFieldResult,
} from '@/lib/v3/plan/types';
import type { V3ChangeEntryInput, V3ChangeLogEntry, V3StoreActor } from '@/lib/v3/store/types';
import { rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { WriteLockBusyError, withWriteLock } from '@/server-actions/internal/writeLock';
import { restoreKey, restoredBy } from '@/server-actions/v3/apply/restorable';
import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { appendChannelChanges, fetchChannelChangeLog } from '@/server-actions/v3/internal/storeRepository';
import { withSectionSummaries } from './sectionSummaries';
import type { DynamicAttributeColumn, RunsheetItemRow } from '@/types/Runsheet';

const log = serverLog('v3Plan');

/** Rock's `ContentChannelItem` entity type, used to find item attributes. */
const CONTENT_CHANNEL_ITEM_ENTITY_TYPE_ID = 208;
/** Read straight from Rock, never from a cache: concurrency checks need the live value. */
const NO_CACHE = true;
/** Same wording as rockBulkSaveRunsheetItems so both write paths deny alike. */
export const INVALID_ITEM_ERROR = 'One or more runsheet items are not part of this runsheet.';
const DELETED_ITEM_ERROR = 'This activity was deleted.';
/** What a delete says when the row no longer reads as it did for the person who asked. */
export const CHANGED_ITEM_ERROR = 'It was changed since, so it was left as it is. Check it and try again.';
export const SAVE_FAILED_ERROR = 'Failed to save changes to Rock.';
/** What a save says when another one holds the field's lock, or took it over. */
export const FIELD_BUSY_ERROR = 'This field is being saved. Please try again.';
const NEW_ROW_CLIENT_ID = 'v3-new-activity';
/**
 * Rows made by an offline add or duplicate, or by a restore with a request key, carry this marker in
 * Rock's free-text item `ForeignKey` (unused by the app for items) once their fields are saved, so
 * the same request sent again does not create them twice.
 */
const OP_MARKER_PREFIX = 'v3op:';
/**
 * Such a row carries this from the create call on, until its fields are saved, so that a retry of
 * the same request finishes that row. It never equals an opMarker, so it never reads as done.
 */
const PENDING_MARKER_PREFIX = 'v3pend:';
/** How long a create waits for an earlier send of the same request. */
const MAKE_WAIT_MS = 5_000;
/** Rock's length for an item's ForeignKey. */
const FOREIGN_KEY_MAX = 100;
/** `Approved` on Rock's ContentChannelItem status enum, as rockBulkSaveRunsheetItems creates rows. */
const APPROVED_STATUS = 2;
const INCOMPLETE_ROW_ERROR = 'An incomplete row may remain. Reload the destination before retrying.';
const UNCONFIRMED_ERROR = 'It could not be confirmed.';
/** How far back saveField looks in the change log to name the last editor of a field. */
const LAST_EDITOR_LOOKBACK = 500;
/** The DURATION attribute id rockBulkSaveRunsheetItems falls back to when the channel's own attribute list lacks it. */
export const FALLBACK_DURATION_ATTRIBUTE_ID = 8432;

/** The caller, already through the shared edit gate for this channel. */
export interface PlanWriteContext {
  channelId: number;
  actor: V3StoreActor;
  /** Set inside a Save (runsheet 542), which records its one version itself: entries are handed over here. */
  collect?: V3ChangeEntryInput[];
}

interface RockAttributeEntry {
  Value?: string | null;
  PersistedTextValue?: string | null;
  ValueFormatted?: string | null;
}

export interface RockItem {
  Id: number;
  ContentChannelId: number;
  ContentChannelTypeId?: number;
  Title?: string | null;
  Order?: number | null;
  ForeignKey?: string | null;
  AttributeValues?: Record<string, RockAttributeEntry>;
}

export function opMarker(opId: string): string {
  return `${OP_MARKER_PREFIX}${opId}`;
}

export function failure(reason: PlanActionFailure['reason'], error: string): PlanActionFailure {
  return { status: 'failed', reason, error };
}

/**
 * The failure a caller who may not write is answered with, or null for one who may and for the website. Asked before
 * anything is locked or compared, so a refusal is never answered as saved.
 */
export function writeRefusal(write: CallerWrite): PlanActionFailure | null {
  const message = callerRefusal(write);
  return message === null ? null : failure('unauthorized', message);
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

/**
 * Reads through the list route: the app's Rock key is granted `GET ContentChannelItems` but not
 * `GET ContentChannelItems/{id}`, which answers 401 on prod. Both return the same item.
 */
async function readItem(itemId: number): Promise<RockItem | null> {
  const rows = (await rockGet(
    '/ContentChannelItems',
    { $filter: `Id eq ${itemId}`, $top: 1, loadAttributes: 'simple' },
    NO_CACHE,
    { mustBeList: true },
  )) as RockItem[];
  return rows.find((row) => row?.Id === itemId) ?? null;
}

/** Every row of the runsheet. An answer that is not a list is an error, never an empty runsheet. */
export async function readChannelRows(channelId: number): Promise<RockItem[]> {
  const rows = (await rockGet(
    '/ContentChannelItems',
    { $filter: `ContentChannelId eq ${channelId}`, $orderby: 'Order asc', $top: 5000, loadAttributes: 'simple' },
    NO_CACHE,
    { mustBeList: true },
  )) as RockItem[];
  return rows.filter((row) => Number.isSafeInteger(row?.Id) && row.Id > 0);
}

export async function readItemColumns(channelId: number, contentChannelTypeId: number | undefined): Promise<DynamicAttributeColumn[]> {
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
    { mustBeList: true },
  )) as Array<{ Id: number; Key: string; Name: string; FieldTypeId?: number }>;
  return attrs.map((attr) => ({ id: attr.Id, key: attr.Key, name: attr.Name, fieldTypeId: attr.FieldTypeId }));
}

/**
 * The item, but only when it belongs to this channel: the same item-id-belongs-to-channel rule
 * rockBulkSaveRunsheetItems applies, checked before any of the item's values are read or returned.
 */
export async function resolveOwnedItem(channelId: number, itemId: number): Promise<RockItem | PlanActionFailure> {
  const item = await readItem(itemId);
  if (!item) return failure('not-found', DELETED_ITEM_ERROR);
  if (item.ContentChannelId !== channelId) return failure('invalid', INVALID_ITEM_ERROR);
  return item;
}

export function isFailure(value: unknown): value is PlanActionFailure {
  return typeof value === 'object' && value !== null && (value as PlanActionFailure).status === 'failed';
}

function rawValue(item: RockItem, key: string): string {
  const entry = item.AttributeValues?.[key];
  if (typeof entry?.Value === 'string') return entry.Value;
  return entry?.PersistedTextValue || entry?.ValueFormatted || '';
}

/** The plain item Title for an activity title, with the fallback rockBulkSaveRunsheetItems writes. */
function plainItemTitle(title: string): string {
  return htmlToPlainText(title) || 'New Segment';
}

export function looksLikePersonKey(value: string): boolean {
  return /^\d+$/.test(value) || /^[0-9a-fA-F-]{32,36}$/.test(value);
}

export function itemTitle(item: RockItem): string {
  return rawValue(item, TITLE_FIELD_KEY) || item.Title || '';
}

/**
 * A field's live value: `display` is what a person sees, `candidates` every stored form a client
 * may have loaded (a person cell holds an alias GUID in Value and the readable name beside it).
 */
export function storedValue(item: RockItem, kind: PlanFieldKind, key: string): { display: string; candidates: string[] } {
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

/** A stored length or song as a plan shows it (Rock's "0", music with no song yet, is empty there); others as they are. */
function planForm(kind: PlanFieldKind, value: string): string {
  if (kind === 'duration') return durationToStored(normalizeDuration(parseFloat(value)));
  if (kind !== 'song') return value;
  const id = parseInt(value, 10);
  return id > 0 ? String(id) : '';
}

/** What Rock gives as a person's readable text, which can still be their key. */
const personText = (entry: { Value?: string | null; PersistedTextValue?: string | null } | undefined) => (entry?.PersistedTextValue || entry?.Value || '').trim();

/** The names a plan shows for the people of a row that Rock keeps no readable text for, by their key. */
function unreadPeople(item: RockItem, columns: readonly DynamicAttributeColumn[]): Promise<Map<string, string>> | Map<string, string> {
  const keys = columns.flatMap(({ key }) => {
    const text = personText(item.AttributeValues?.[key]);
    return resolveFieldKind(key, columns) === 'person' && looksLikePersonKey(text) ? [text] : [];
  });
  return keys.length > 0 ? resolvePersonNames(keys) : new Map();
}

/** The row with those names beside their keys, as Rock would keep them. */
function withPeople(item: RockItem, names: ReadonlyMap<string, string>): RockItem {
  if (names.size === 0) return item;
  const values = Object.entries(item.AttributeValues ?? {}).map(([key, entry]) => {
    const name = names.get(personText(entry));
    return [key, name ? { ...entry, PersistedTextValue: name } : entry];
  });
  return { ...item, AttributeValues: Object.fromEntries(values) };
}

/** What a row holds now that differs from `baseFields`, the row as the person had it. */
export function changedSince(row: RockItem, baseFields: Record<string, string>, columns: readonly DynamicAttributeColumn[]) {
  // A plan's fields name every column it shows: one it does not show is not compared.
  const keys = new Set([TITLE_FIELD_KEY, DURATION_FIELD_KEY, SONG_FIELD_KEY, SECTION_FIELD_KEY, ...Object.keys(baseFields)]);
  return [...keys].flatMap((key) => {
    const kind = resolveFieldKind(key, columns);
    if (!kind || key === SIBLINGKEY_ATTRIBUTE_KEY) return [];
    const stored = storedValue(row, kind, key);
    const base = baseFields[key] ?? '';
    // A stored length or song also counts as what a plan shows for it: 0 or none where it cannot be read as one.
    return [...stored.candidates, planForm(kind, stored.display)].some((candidate) => fieldValuesEqual(kind, planForm(kind, base), candidate))
      ? []
      : [{ field: key, base, theirs: stored.display }];
  });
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

export function orderOnlyRow(item: RockItem, order: number): RunsheetItemRow {
  return { ...rowFor(item), order, changedKeys: ['order'] };
}

/** Records a change set in the V3 store. Never throws: the Rock write has already happened. */
export async function recordPlanChanges(ctx: PlanWriteContext, entries: V3ChangeEntryInput[], snapshot?: Record<string, unknown>): Promise<PlanHistoryOutcome> {
  if (ctx.collect) {
    ctx.collect.push(...entries);
    return { recorded: false, reason: 'unchanged' };
  }
  const config = getV3StoreConfig();
  if (!config) return { recorded: false, reason: 'unconfigured' };
  try {
    const worded = await withSectionSummaries(ctx.channelId, entries);
    const result = await appendChannelChanges(config, { channelId: ctx.channelId, actor: ctx.actor, entries: worded, snapshot });
    return { recorded: true, revision: result.revision };
  } catch (error) {
    log.warn('Rock write succeeded, but recording the V3 change set failed:', error instanceof Error ? error.message : error);
    return { recorded: false, reason: 'error' };
  }
}

/** The newest V3 change-log entry for one field, or null (no store, no entry, or the store failed). */
export async function latestFieldEntry(channelId: number, itemId: number, key: string): Promise<V3ChangeLogEntry | null> {
  const config = getV3StoreConfig();
  if (!config) return null;
  try {
    const entries = await fetchChannelChangeLog(config, channelId, { limit: LAST_EDITOR_LOOKBACK });
    return entries.find((e) => e.itemId === itemId && e.fieldKey === key) ?? null;
  } catch (error) {
    log.warn('Could not read the V3 change log for a conflict:', error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Writes through rockBulkSaveRunsheetItems, which re-applies the edit gate and the
 * item-belongs-to-channel check, so the V3 path cannot write anything the classic editor could not.
 */
export async function bulkWrite(
  ctx: PlanWriteContext,
  items: RunsheetItemRow[],
  deletedItemIds: number[] = [],
  checkLease?: () => Promise<void>,
  onConfirmedWrite?: (value: string) => void,
  strictRowWrites = false,
): Promise<{ ok: true; createdId?: number } | { ok: false; failure: PlanActionFailure }> {
  const result = await rockBulkSaveRunsheetItems(ctx.channelId, items, deletedItemIds, undefined, undefined, undefined, undefined, checkLease, onConfirmedWrite, strictRowWrites);
  await checkLease?.();
  if (!result.success) {
    // A new row Rock did create while another part of the save failed would be invisible to the
    // caller (told the add failed) and duplicated on retry, so take it back out.
    const orphan = result.results?.find((r) => r.clientId === NEW_ROW_CLIENT_ID)?.rockId;
    if (orphan) {
      const cleanup = await rockBulkSaveRunsheetItems(ctx.channelId, [], [orphan], undefined, undefined, undefined, undefined, checkLease, undefined, strictRowWrites)
        .catch(() => null);
      if (!cleanup?.success) {
        log.warn('Could not remove a row left by a failed save.', { channelId: ctx.channelId, itemId: orphan });
        return { ok: false, failure: failure('rock-error', INCOMPLETE_ROW_ERROR) };
      }
    }
    return { ok: false, failure: failure('rock-error', result.error || SAVE_FAILED_ERROR) };
  }

  // rockBulkSaveRunsheetItems recreates a row that vanished from Rock since it was read (the
  // classic editor wants that). Here it would resurrect a row another editor just deleted, so undo it.
  const recreated = (result.results ?? []).filter(
    (r) => typeof r.clientId === 'number' && typeof r.rockId === 'number' && r.rockId !== r.clientId,
  );
  if (recreated.length > 0) {
    // Any new row created in the same save goes too: the caller is told it failed and may retry.
    const createdNew = result.results?.find((r) => r.clientId === NEW_ROW_CLIENT_ID && r.ok)?.rockId;
    const undo = [...recreated.map((r) => r.rockId as number), ...(createdNew ? [createdNew] : [])];
    await rockBulkSaveRunsheetItems(ctx.channelId, [], undo, undefined, undefined, undefined, undefined, checkLease);
    await checkLease?.();
    return { ok: false, failure: failure('not-found', DELETED_ITEM_ERROR) };
  }

  const created = result.results?.find((r) => r.clientId === NEW_ROW_CLIENT_ID)?.rockId;
  return { ok: true, createdId: created };
}

class FieldLeaseLost extends Error {
  constructor(readonly kind: PlanFieldKind | null) { super(); }
}

/** The stored values a field held just before a write: `value` is the attribute, `title` the item Title (title fields only). */
export interface CopiedFieldBefore {
  value: string;
  title?: string;
}

/**
 * A write a copy made, or may have made, to one field. `before` is what a fresh read found right
 * before the first request went out. `wrote` is the stored attribute value read back after it that
 * was read while the field lease was held, so a later check compares stored values and never display
 * text. It stays unset when the read-back could not be confirmed under the lease.
 */
export interface SaveAttempt {
  key: string;
  kind: PlanFieldKind;
  before: CopiedFieldBefore;
  wrote?: string;
  /** True once Rock confirmed a write to this field; false when a request may have been sent and not answered. */
  confirmed: boolean;
}

/**
 * What runSaveField tells a copy. `attempt` is set just before a Rock request that writes the field
 * is sent, and stays set whatever happens next (an error, a lost lease). A save that stopped before
 * that, such as a denied access recheck or a failed read, leaves it unset. `rockError` keeps a Rock
 * write error even when the read-back then shows the copied value or another editor's.
 */
export interface SaveTrace {
  attempt?: SaveAttempt;
  rockError?: string;
  /** The key a song write cleared, or may have: what a rollback puts back. */
  clearedKeys?: string;
}

/** The raw stored attribute, not the display form (a person cell stores an alias GUID here). */
export function storedRaw(item: RockItem, key: string): string {
  const value = item.AttributeValues?.[key]?.Value;
  return typeof value === 'string' ? value : '';
}

function beforeOf(row: RockItem, kind: PlanFieldKind, key: string): CopiedFieldBefore {
  return kind === 'title' ? { value: storedRaw(row, TITLE_FIELD_KEY), title: row.Title ?? '' } : { value: storedRaw(row, key) };
}

/** One Rock request that writes part of a field, and the value it stores. */
interface FieldWriteStep {
  value: string;
  send: () => Promise<unknown>;
}

function copiedAttributeId(kind: PlanFieldKind, key: string, columns: readonly DynamicAttributeColumn[]): number | undefined {
  const attributeKey = kind === 'title' ? TITLE_FIELD_KEY : key;
  return columns.find((column) => column.key === attributeKey)?.id ?? (kind === 'duration' ? FALLBACK_DURATION_ATTRIBUTE_ID : undefined);
}

/** The requests that write one field of an existing item, as rockBulkSaveRunsheetItems would send them. */
async function copiedWriteSteps(itemId: number, kind: PlanFieldKind, key: string, value: string, columns: readonly DynamicAttributeColumn[], form?: string): Promise<FieldWriteStep[]> {
  const attributeId = copiedAttributeId(kind, key, columns);
  const stored = form ?? (kind === 'duration' ? String(Number(value.trim()) || 0) : kind === 'song' ? (value.trim() ? String(Number(value.trim())) : '') : value);
  const steps: FieldWriteStep[] = [];
  if (kind === 'title') {
    const plain = plainItemTitle(value);
    steps.push({ value: plain, send: () => rockPatch(`/ContentChannelItems/${itemId}`, { Title: plain }) });
  }
  if (attributeId) {
    const rows = (await rockGet('/AttributeValues', { $filter: `EntityId eq ${itemId} and AttributeId eq ${attributeId}`, $select: 'Id,AttributeId' }, NO_CACHE)) as Array<{ Id?: number }> | null;
    const existing = rows?.find((row) => row?.Id)?.Id;
    if (existing) steps.push({ value: stored, send: () => rockPatch(`/AttributeValues/${existing}`, { Value: stored }) });
    // Nothing stored and nothing to store: skip rather than write an empty row.
    else if (stored) steps.push({ value: stored, send: () => rockPost('/AttributeValues', { AttributeId: attributeId, EntityId: itemId, Value: stored }) });
  }
  return steps;
}

type CopiedWriteOutcome = { ok: true } | { ok: false; failure: PlanActionFailure } | { ok: false; early: SaveFieldResult };

/**
 * Writes one field of a copy straight to Rock, so it can tell a request that was sent from one that
 * never was. It repeats the edit gate, then does every read the write needs (attributes, the stored
 * value row) and only then reads the item once more: that read is the before-value a rollback
 * restores, so nothing that reads Rock sits between it and the first request. A write landing inside
 * that last round trip is the known race tracked in issue #253. `trace.attempt` is set immediately
 * before each request goes out and is kept whatever follows; a failure before that leaves it unset.
 */
export async function writeCopiedField(w: {
  ctx: PlanWriteContext;
  item: RockItem;
  kind: PlanFieldKind;
  key: string;
  value: string;
  /** The exact attribute value to store, when it is not the one this write makes from `value`. */
  storedForm?: string;
  columns: readonly DynamicAttributeColumn[];
  checkLease: () => Promise<void>;
  /** Null while Rock still holds what the client loaded; otherwise what to return instead of writing. */
  staleness: (row: RockItem) => Promise<SaveFieldResult | null>;
  attempt: SaveAttempt;
  trace: SaveTrace;
  confirmed: string[];
}): Promise<CopiedWriteOutcome> {
  const { ctx, item, kind, key, checkLease, attempt, trace } = w;
  let steps: FieldWriteStep[];
  /** For a song: the write that clears its key, and what to put back if the song is then refused. */
  let clearKeys: { steps: FieldWriteStep[]; song: string; keys: string } | undefined;
  try {
    await checkLease();
    const access = await requireV3ChannelEditAccess(ctx.channelId);
    if (!access.allowed) return { ok: false, failure: failure(access.notFound ? 'not-found' : 'unauthorized', access.error) };
    await checkLease();
    steps = await copiedWriteSteps(item.Id, kind, key, w.value, w.columns, w.storedForm);
    const keySteps = kind === 'song' ? await copiedWriteSteps(item.Id, 'songKeys', SONG_KEYS_FIELD_KEY, '', w.columns) : [];
    await checkLease();
    const latest = await readItem(item.Id);
    await checkLease();
    if (!latest) return { ok: false, failure: failure('not-found', DELETED_ITEM_ERROR) };
    if (latest.ContentChannelId !== ctx.channelId) return { ok: false, failure: failure('invalid', INVALID_ITEM_ERROR) };
    const changed = await w.staleness(latest);
    if (changed) return { ok: false, early: changed };
    attempt.before = beforeOf(latest, kind, key);
    const keys = storedRaw(latest, SONG_KEYS_FIELD_KEY);
    if (keys && keySteps.length > 0 && songNumber(storedRaw(latest, key)) !== songNumber(w.value)) {
      clearKeys = { steps: keySteps, song: storedRaw(latest, key), keys };
    }
  } catch (error) {
    if (error instanceof FieldLeaseLost) throw error;
    return { ok: false, failure: failure('rock-error', SAVE_FAILED_ERROR) };
  }
  try {
    // The old key goes first, so it is never left on a song it was not set for.
    for (const step of clearKeys?.steps ?? []) {
      await checkLease();
      trace.clearedKeys = clearKeys!.keys;
      await step.send();
    }
    for (const step of steps) {
      await checkLease();
      trace.attempt = attempt;
      await step.send();
      w.confirmed.push(step.value);
      attempt.confirmed = true;
    }
  } catch (error) {
    if (clearKeys) {
      const songAttributeId = copiedAttributeId(kind, key, w.columns)!;
      const keyAttributeId = copiedAttributeId('songKeys', SONG_KEYS_FIELD_KEY, w.columns)!;
      await putSongKeyBack({ itemId: item.Id, songAttributeId, keyAttributeId, song: clearKeys.song, key: clearKeys.keys })
        .catch((failed) => log.warn('Could not put a song key back:', failed instanceof Error ? failed.message : failed));
    }
    throw error;
  } finally {
    if (trace.attempt) invalidatePlanCache(ctx.channelId);
  }
  await checkLease();
  return { ok: true };
}

export interface SaveFieldOptions {
  /** `baseValue` is a person cell's stored attribute value: the name Rock keeps beside a key does not match it. */
  rawPersonBase?: boolean;
  /** Runs under the cell lock, right before the Rock write. A returned reason refuses the save. */
  beforeWrite?: () => Promise<string | null>;
}

/** Field-level optimistic concurrency: writes only when Rock still holds the value the client loaded. */
/** Cross-service copies also re-check the unique title before saving to the reviewed item. */
export async function runSaveField(ctx: PlanWriteContext, input: Omit<SaveFieldInput, 'channelId'>, expectedCopyIdentity?: CopyRowIdentity, trace?: SaveTrace, options?: SaveFieldOptions): Promise<SaveFieldResult> {
  const refused = writeRefusal({ method: 'PATCH', path: `/ContentChannelItems/${input.itemId}` });
  if (refused) return refused;
  const key = canonicalFieldKey(input.field);
  const release = await acquireFieldLock(ctx.channelId, input.itemId, key);
  if (!release) return failure('rock-error', FIELD_BUSY_ERROR);
  let keyLock: FieldLock | null | undefined;
  try {
    // A song save may clear the key, so no one saves a key while it runs.
    keyLock = key === SONG_FIELD_KEY ? await acquireFieldLock(ctx.channelId, input.itemId, SONG_KEYS_FIELD_KEY) : undefined;
    if (keyLock === null) return failure('rock-error', FIELD_BUSY_ERROR);
    return await saveFieldLocked(ctx, input, key, release, expectedCopyIdentity, trace, options);
  } catch (error) {
    // A failed renewal stops the save: no further Rock write, and at most one read to name their value.
    if (error instanceof FieldLeaseLost) {
      if (error.kind) {
        try {
          const current = await readItem(input.itemId);
          if (current?.ContentChannelId === ctx.channelId) {
            return { status: 'conflict', itemId: input.itemId, field: key, theirs: storedValue(current, error.kind, key).display, by: null };
          }
        } catch { /* A failed read cannot supply a reliable conflict value. */ }
      }
      return failure('rock-error', FIELD_BUSY_ERROR);
    }
    throw error;
  } finally {
    await keyLock?.();
    await release();
  }
}

async function saveFieldLocked(ctx: PlanWriteContext, input: Omit<SaveFieldInput, 'channelId'>, key: string, lease: FieldLock, expectedCopyIdentity?: CopyRowIdentity, trace?: SaveTrace, options?: SaveFieldOptions): Promise<SaveFieldResult> {
  let kind: PlanFieldKind | null = null;
  const checkLease = async () => { if (!(await lease.renew())) throw new FieldLeaseLost(kind); };
  await checkLease();
  const owned = await resolveOwnedItem(ctx.channelId, input.itemId);
  if (isFailure(owned)) return owned;
  const item = owned;
  if (expectedCopyIdentity !== undefined) {
    const { title, targetLineage, viaLineage } = expectedCopyIdentity;
    const currentLineage = (row: RockItem) => rawValue(row, SIBLINGKEY_ATTRIBUTE_KEY).trim() || undefined;
    const matchesIdentity = (row: RockItem) =>
      viaLineage
        ? currentLineage(row) === targetLineage
        : normalizedCopyTitle(itemTitle(row)) === title && isHeading(row) === Boolean(expectedCopyIdentity.section);
    const matches = (await readChannelRows(ctx.channelId)).filter(matchesIdentity);
    if (matches.length !== 1 || matches[0].Id !== item.Id || !matchesIdentity(item) || currentLineage(matches[0]) !== targetLineage) {
      return failure('conflict', 'The matching activity changed. Preview again.');
    }
  }

  await checkLease();
  const columns = await readItemColumns(ctx.channelId, item.ContentChannelTypeId);
  kind = resolveFieldKind(key, columns);
  // None is ever a plan column, so a runsheet whose Rock channel lacks the field has nowhere to put it.
  if (!kind || ((kind === 'song' || kind === 'songKeys' || kind === 'section') && !columns.some((col) => col.key === key))) {
    return failure('invalid', 'This field cannot be edited.');
  }

  const invalid = validateFieldValue(kind, input.value, { restoring: input.restoring });
  if (invalid) return failure('rejected', invalid);

  const current = storedValue(item, kind, key);
  /** Null when Rock still holds the value the client loaded; otherwise the result to return without writing. */
  const staleness = async (row: RockItem): Promise<SaveFieldResult | null> => {
    const stored = storedValue(row, kind, key);
    if (kind === 'songKeys' && input.songItemId !== undefined && songNumber(storedRaw(row, SONG_FIELD_KEY)) !== (input.songItemId ?? 0)) {
      return fieldConflict(ctx, row.Id, kind, key, stored);
    }
    const matches = (value: string | null, candidates = stored.candidates) => candidates.some((candidate) => fieldValuesEqual(kind, value, candidate));
    const baseCandidates = options?.rawPersonBase && kind === 'person' ? [storedRaw(row, key)] : stored.candidates;
    if (matches(input.baseValue, baseCandidates)) return null;
    // This exact change is already in Rock: a retry of the caller's own save that landed (even if Rock
    // re-encoded the markup), or someone else making the same edit. Nothing to write or resolve.
    if (matches(input.value)) {
      return { status: 'saved', itemId: row.Id, field: key, value: stored.display, history: { recorded: false, reason: 'unchanged' } };
    }
    return fieldConflict(ctx, row.Id, kind, key, stored);
  };
  const early = await staleness(item);
  if (early) return early;

  // A timed value must be in its stored form, so a restore cannot write minutes outside a day either.
  // Any other value a restore brings goes back exactly as Rock held it.
  if (kind === 'section' && /^(end|length):/.test(input.value) && !isStoredSection(input.value)) return failure('rejected', 'Invalid section time.');
  // A restore puts back what was there, whatever has moved above it since.
  if (kind === 'section' && input.value && !input.restoring) {
    const section = parseSection(input.value);
    const planned = timingRows(await readChannelRows(ctx.channelId)).map((row) => (row.id === item.Id ? { ...row, section } : row));
    if (endsTooEarly(planned, new Set([item.Id])) !== null) return failure('rejected', endTooEarlyError(htmlToPlainText(itemTitle(item))));
  }

  // Only Rock's known re-encodings (fieldValuesEqual) count as this write: a value that differs in
  // formatting alone is another editor's change, so it is a conflict, not a save.
  const reflectsThisWrite = (stored: { candidates: string[] }) =>
    stored.candidates.some((candidate) => fieldValuesEqual(kind, input.value, candidate));
  const confirmed: string[] = [];
  let readBack: RockItem | null;
  const attributeKey = kind === 'title' ? TITLE_FIELD_KEY : key;
  const attempt: SaveAttempt = { key, kind, before: beforeOf(item, kind, key), confirmed: false };
  // Classic-editor writes can race between our write and this read-back (issue #253).
  // Only call after confirming the lease still holds following the read.
  const noteWrote = (row: RockItem) => {
    if (trace?.attempt) attempt.wrote = storedRaw(row, attributeKey);
  };
  const refused = await options?.beforeWrite?.();
  if (refused) return failure('rejected', refused);
  try {
    await checkLease();
    let writeFailure: PlanActionFailure | null = null;
    let writeError: unknown = null;
    try {
      const write = trace
        ? await writeCopiedField({ ctx, item, kind, key, value: input.value, columns, checkLease, staleness, attempt, trace, confirmed })
        : await bulkWrite(ctx, [singleFieldRow(item, kind, key, input.value)], [], checkLease, (value) => { confirmed.push(value); }, expectedCopyIdentity !== undefined);
      if ('early' in write) return write.early;
      if (!write.ok) writeFailure = write.failure;
    } catch (error) {
      if (error instanceof FieldLeaseLost) throw error;
      writeError = error;
    }
    if (writeError || writeFailure?.reason === 'rock-error') {
      // A copy knows whether a request went out; any other save has to assume one did.
      const dispatched = !trace || trace.attempt !== undefined;
      if (trace && dispatched) trace.rockError = SAVE_FAILED_ERROR;
      if (dispatched) {
        // The write may have landed, so live Rock decides. The error is kept even if this turns into a conflict.
        await checkLease();
        const committed = await readItem(item.Id).catch(() => null);
        await checkLease();
        if (committed?.ContentChannelId === ctx.channelId) {
          const stored = storedValue(committed, kind, key);
          // A failed request may not have landed; do not attribute an unrelated value to it.
          if (reflectsThisWrite(stored)) noteWrote(committed);
          const partialTitle = kind === 'title' && confirmed.length === 1;
          if (!partialTitle && reflectsThisWrite(stored)) return finishSavedField(ctx, item, kind, key, current.display, committed);
          if (!stored.candidates.some((candidate) => fieldValuesEqual(kind, current.display, candidate))) {
            return fieldConflict(ctx, item.Id, kind, key, stored);
          }
        }
      }
    }
    if (writeFailure) return writeFailure;
    if (writeError) throw writeError;
    await checkLease();
    readBack = await readItem(item.Id);
    await checkLease();
    if (!readBack) return failure('not-found', DELETED_ITEM_ERROR);
    noteWrote(readBack);
  } catch (error) {
    if (!(error instanceof FieldLeaseLost) || confirmed.length === 0) throw error;
    let previous = current.display;
    const history = await recordPlanChanges(ctx, confirmed.map((value) => {
      const entry = { itemId: item.Id, fieldKey: key, beforeValue: previous, afterValue: value, itemLabel: htmlToPlainText(itemTitle(item)) };
      previous = value;
      return entry;
    }));
    try {
      const fresh = await readItem(item.Id);
      if (fresh?.ContentChannelId === ctx.channelId) {
        const saved = storedValue(fresh, kind, key);
        const complete = kind !== 'title' || confirmed.length >= 2;
        if (complete && reflectsThisWrite(saved)) {
          return { status: 'saved', itemId: item.Id, field: key, value: saved.display, history };
        }
        return { status: 'conflict', itemId: item.Id, field: key, theirs: saved.display, by: null };
      }
    } catch { /* No reliable conflict value is available. */ }
    return failure('rock-error', FIELD_BUSY_ERROR);
  }
  const saved = storedValue(readBack, kind, key);
  // Rock's value either reflects this write (possibly re-encoded) or another writer replaced it
  // between the write and the read-back. Report the latter as a conflict and do not write again.
  if (!reflectsThisWrite(saved)) return fieldConflict(ctx, item.Id, kind, key, saved);

  return finishSavedField(ctx, item, kind, key, current.display, readBack);
}

/** A field a copy wrote (or may have written), with the value it sent. */
export interface CopiedFieldWrite extends SaveAttempt {
  itemId: number;
  written: string;
}

/**
 * What became of one copied field. restored: put back. unchanged: Rock holds the value from before
 * the copy (it never landed, or is already back), so there was nothing to do. changed: Rock holds
 * neither, so someone else changed it since and it was left alone. still-held: Rock still holds the
 * copied value and it could not be put back. unknown: Rock could not be read or locked, so the state
 * is unconfirmed.
 */
export type RollbackOutcome = 'restored' | 'unchanged' | 'changed' | 'still-held' | 'unknown';

type PartState = 'held' | 'unchanged' | 'changed' | 'unknown';

/**
 * Whether one stored part (an attribute value, or the item Title) still holds what the copy wrote.
 * It compares stored values only: `wrote` is the value read back right after the copy wrote it,
 * and a person cell's display text is never consulted, because it can lag the stored GUID. When a
 * person cell's stored value matches neither the value from before nor anything this copy provably
 * wrote, it may be this copy's value in another form, so it is unknown rather than someone else's.
 */
function partState(equal: (a: string, b: string) => boolean, live: string, before: string, written: string, wrote: string | undefined, person: boolean): PartState {
  if (wrote !== undefined) {
    if (live === before) return 'unchanged';
    return live === wrote ? 'held' : 'changed';
  }
  if (equal(before, written)) return 'unchanged';
  if (equal(live, written)) return 'held';
  if (equal(live, before)) return 'unchanged';
  return person ? 'unknown' : 'changed';
}

const ROLLBACK_PRIORITY: RollbackOutcome[] = ['still-held', 'unknown', 'changed', 'restored', 'unchanged'];

/**
 * Puts one field a copy wrote back to the stored value it held before. A title has two stored
 * parts, the attribute and the item Title, and each is handled on its own: the lease is renewed and
 * Rock is read again right before each write, and a part whose live value no longer holds the
 * copied value is left alone. Rock has no conditional write. The classic editor now takes the same
 * per-cell lock (issue #253), but a write from any other source that reaches Rock between that read
 * and the write can still be overwritten. Each write is therefore read back: a stored value that is neither the one from
 * before nor the copied one is reported as changed by someone else, never as restored.
 */
export async function rollbackCopiedField(
  ctx: PlanWriteContext,
  write: CopiedFieldWrite,
  /** The cell's lock, when the caller still holds it: it stays the caller's to release. */
  held?: FieldLock,
): Promise<RollbackOutcome> {
  const { itemId, key, kind, before, written, wrote, confirmed } = write;
  const release = held ?? (await acquireFieldLock(ctx.channelId, itemId, key));
  if (!release) return 'unknown';
  let patched = false;
  try {
    const checkLease = async () => { if (!(await release.renew())) throw new FieldLeaseLost(kind); };
    await checkLease();
    const first = await readItem(itemId);
    if (!first) return 'unchanged';
    if (first.ContentChannelId !== ctx.channelId) return 'unknown';

    // What the writes need is looked up first: these are not the live values being checked.
    const attributeKey = kind === 'title' ? TITLE_FIELD_KEY : key;
    const attributeId = copiedAttributeId(kind, key, await readItemColumns(ctx.channelId, first.ContentChannelTypeId));
    const valueRows = attributeId
      ? ((await rockGet('/AttributeValues', { $filter: `EntityId eq ${itemId} and AttributeId eq ${attributeId}` }, NO_CACHE)) as Array<{ Id: number }> | null)
      : null;
    const valueRowId = valueRows?.[0]?.Id;

    const sameValue = (a: string, b: string) => kind === 'person' ? a === b : fieldValuesEqual(kind, a, b);
    const parts: Array<{ state: (row: RockItem) => PartState; patch?: () => Promise<unknown> }> = [{
      state: (row) => {
        const live = storedRaw(row, attributeKey);
        return partState(sameValue, live, before.value, written, wrote, kind === 'person');
      },
      patch: valueRowId ? () => rockPatch(`/AttributeValues/${valueRowId}`, { Value: before.value }) : undefined,
    }];
    if (kind === 'title') {
      const plain = htmlToPlainText(written);
      parts.push({
        state: (row) => partState((a, b) => a === b, row.Title ?? '', before.title ?? '', plain, undefined, false),
        patch: () => rockPatch(`/ContentChannelItems/${itemId}`, { Title: before.title ?? '' }),
      });
    }
    /** What a part's stored value says about the rollback of it, when read back from Rock. */
    const outcomeOf = (state: PartState): RollbackOutcome => ({ held: 'still-held', unchanged: 'restored', changed: 'changed', unknown: 'unknown' } as const)[state];

    const outcomes: RollbackOutcome[] = [];
    for (const part of parts) {
      await checkLease();
      const live = await readItem(itemId);
      // A read can outlast the lease, and another editor may have the lock and have saved since:
      // the lease must still be ours after the read, which is also just before the write.
      await checkLease();
      if (!live) { outcomes.push('unchanged'); continue; }
      if (live.ContentChannelId !== ctx.channelId) { outcomes.push('unknown'); continue; }
      const state = part.state(live);
      if (state !== 'held') {
        // Without a confirmed write or read-back, a different value may predate the copy.
        outcomes.push(state === 'changed' ? (confirmed || wrote !== undefined ? 'changed' : 'unchanged') : state === 'unknown' ? 'unknown' : 'unchanged');
        continue;
      }
      if (!part.patch) { outcomes.push('still-held'); continue; }
      patched = true;
      // A failed write may still have landed in part; the read-back decides.
      await part.patch().catch(() => undefined);
      try {
        const after = await readItem(itemId);
        if (!after) outcomes.push('unchanged');
        else if (after.ContentChannelId !== ctx.channelId) outcomes.push('unknown');
        else outcomes.push(outcomeOf(part.state(after)));
      } catch {
        outcomes.push('unknown');
      }
    }
    return ROLLBACK_PRIORITY.find((outcome) => outcomes.includes(outcome)) ?? 'unchanged';
  } catch {
    return 'unknown';
  } finally {
    if (patched) invalidatePlanCache(ctx.channelId);
    if (!held) await release();
  }
}

/** A conflict naming the V3 editor whose change produced the value Rock holds, when there is one. */
export async function fieldConflict(
  ctx: PlanWriteContext,
  itemId: number,
  kind: PlanFieldKind,
  key: string,
  stored: { display: string; candidates: string[] },
): Promise<SaveFieldResult> {
  const entry = await latestFieldEntry(ctx.channelId, itemId, key);
  const produced = entry !== null && stored.candidates.some((candidate) => fieldValuesEqual(kind, entry.afterValue, candidate));
  return {
    status: 'conflict',
    itemId,
    field: key,
    theirs: stored.display,
    by: produced ? { personId: entry.actorPersonId, displayName: entry.actorDisplayName, changedAt: entry.changedAt } : null,
  };
}

/** A field write Rock committed: returns Rock's read-back and records the change set. */
async function finishSavedField(
  ctx: PlanWriteContext,
  item: RockItem,
  kind: PlanFieldKind,
  key: string,
  before: string,
  readBack: RockItem,
): Promise<SaveFieldResult> {
  const saved = storedValue(readBack, kind, key);
  const itemLabel = htmlToPlainText(itemTitle(readBack));
  const entries: V3ChangeEntryInput[] = [{ itemId: item.Id, fieldKey: key, beforeValue: before, afterValue: saved.display, itemLabel }];
  // The key a song change took with it, after the song, so that putting a version back writes them in this order.
  const keys = storedRaw(item, SONG_KEYS_FIELD_KEY);
  if (kind === 'song' && keys && storedRaw(readBack, SONG_KEYS_FIELD_KEY) !== keys) {
    entries.push({ itemId: item.Id, fieldKey: SONG_KEYS_FIELD_KEY, beforeValue: keys, afterValue: storedRaw(readBack, SONG_KEYS_FIELD_KEY), itemLabel });
  }
  const history = fieldValuesEqual(kind, before, saved.display)
    ? ({ recorded: false, reason: 'unchanged' } as const)
    : await recordPlanChanges(ctx, entries);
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

/** The order a new row takes at `index` among the sorted rows, and the later rows moved down for it. */
export function roomAt(rows: RockItem[], index: number): { order: number; shifted: RunsheetItemRow[] } {
  const sorted = sortRows(rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 })));
  const { order, updates } = planInsertAt(sorted, index);
  const byId = new Map(rows.map((row) => [row.Id, row]));
  return { order, shifted: updates.map((update) => orderOnlyRow(byId.get(update.id)!, update.order)) };
}

/** What a new activity is to hold. */
type ActivityContent = Pick<ActivitySnapshot, 'title' | 'durationMinutes' | 'songItemId' | 'attributeValues'>;

/** A new activity and the place it takes among the sorted rows. */
interface Placement {
  content: ActivityContent;
  index: number;
}

/** How the change log words the way an activity came to be. */
type MadeBy = 'Added' | 'Duplicated' | 'Restored';

/** What the change log calls a row: a heading is a section, anything else an activity. */
function rowNoun(attributeValues: Record<string, string>): string {
  return parseSection(attributeValues[SECTION_FIELD_KEY]) ? 'section' : 'activity';
}

function recordMade(ctx: PlanWriteContext, itemId: number, madeBy: MadeBy, content: ActivityContent): Promise<PlanHistoryOutcome> {
  const label = htmlToPlainText(content.title);
  return recordPlanChanges(ctx, [
    { itemId, fieldKey: 'activity', beforeValue: null, afterValue: label, summary: `${madeBy} ${rowNoun(content.attributeValues)} "${label}"` },
  ]);
}

function isHeading(row: RockItem): boolean {
  return parseSection(rawValue(row, SECTION_FIELD_KEY)) !== undefined;
}

/** The runsheet's activities and headings, in order, as the one walk of times takes them. */
export function timingRows(rows: readonly RockItem[]) {
  const byId = new Map(rows.map((row) => [row.Id, row]));
  return sortRows(rows.filter((row) => !isRosterRow({ title: row.Title })).map((row) => ({ id: row.Id, order: row.Order ?? 0 }))).map(({ id }) => {
    const row = byId.get(id)!;
    return { id, durationMinutes: normalizeDuration(rawValue(row, DURATION_FIELD_KEY)), section: parseSection(rawValue(row, SECTION_FIELD_KEY)) };
  });
}

/** Inserts a new row at `index` among the sorted rows, moving later rows down as needed. */
async function insertRow(
  ctx: PlanWriteContext,
  rows: RockItem[],
  index: number,
  draft: ActivityContent,
): Promise<{ ok: true; itemId: number } | { ok: false; failure: PlanActionFailure }> {
  const { order, shifted } = roomAt(rows, index);

  const newRow: RunsheetItemRow = {
    id: NEW_ROW_CLIENT_ID,
    isNew: true,
    title: draft.title,
    order,
    duration: draft.durationMinutes,
    songItemId: draft.songItemId,
    attributeValues: { ...draft.attributeValues, [TITLE_FIELD_KEY]: draft.title },
  };

  const write = await bulkWrite(ctx, [...shifted, newRow]);
  if (!write.ok) return write;
  if (!write.createdId) return { ok: false, failure: failure('rock-error', SAVE_FAILED_ERROR) };
  return { ok: true, itemId: write.createdId };
}

/** The answer for the row an earlier run of the same request finished, if any. */
/** The marker a row carries until the request that makes it has saved its fields. */
export function pendingMarker(marker: string): string {
  return `${PENDING_MARKER_PREFIX}${marker.slice(OP_MARKER_PREFIX.length)}`;
}

function replayedRow(rows: RockItem[], marker: string): ActivityActionResult | null {
  const row = rows.find((r) => r.ForeignKey === marker);
  return row ? { status: 'saved', itemId: row.Id, history: { recorded: false, reason: 'unchanged' } } : null;
}

export function positionOf(rows: RockItem[], itemId: number): number {
  return sortRows(rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 }))).findIndex((row) => row.id === itemId);
}

/**
 * Runs a create that carries a request marker while no other call holds that marker, so two sends of one request at
 * the same moment make one row: the second reads the runsheet once the first is done and finds its row (issue 467).
 * The lock only puts them in order. A call that stopped halfway can hold it for up to a minute, so after MAKE_WAIT_MS,
 * or when the lock cannot be had at all, the work runs anyway and finishes the row it finds.
 */
async function oneAtATime(ctx: PlanWriteContext, marker: string | undefined, work: () => Promise<ActivityActionResult>): Promise<ActivityActionResult> {
  if (!marker) return work();
  let started = false;
  const run = () => {
    started = true;
    return work();
  };
  try {
    return await withWriteLock(`runsheet:v3:make:${ctx.channelId}:${marker}`, run, MAKE_WAIT_MS);
  } catch (error) {
    // An error from the work itself is not a busy lock: running it again could write twice.
    if (started || !(error instanceof WriteLockBusyError)) throw error;
    return work();
  }
}

export function runAddActivity(
  ctx: PlanWriteContext,
  input: { afterItemId?: number | null; title: string; durationMinutes?: number },
  marker?: string,
): Promise<ActivityActionResult> {
  return oneAtATime(ctx, marker, () => addRow(ctx, input, marker));
}

async function addRow(
  ctx: PlanWriteContext,
  input: { afterItemId?: number | null; title: string; durationMinutes?: number },
  marker?: string,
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

  const content: ActivityContent = { title: input.title, durationMinutes, songItemId: null, attributeValues: {} };
  if (marker) return createOnce(ctx, rows, marker, 'Added', () => ({ content, index }));

  const inserted = await insertRow(ctx, rows, index, content);
  if (!inserted.ok) return inserted.failure;
  return { status: 'saved', itemId: inserted.itemId, history: await recordMade(ctx, inserted.itemId, 'Added', content) };
}

function normalizedCopyTitle(value: string): string {
  return htmlToPlainText(value).toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Appends a reviewed cross-service row. Only the new item is written, even if old rows share an
 * order value. The source data and eligible keys are supplied by the authorized copy command.
 */
export async function appendCopiedActivity(
  ctx: PlanWriteContext,
  fields: ReadonlyArray<{ key: string; kind: PlanFieldKind; raw: string }>,
  identity: CopyRowIdentity,
  checkLease: () => Promise<void>,
): Promise<ActivityActionResult> {
  const refused = writeRefusal({ method: 'POST', path: '/ContentChannelItems' });
  if (refused) return refused;
  const title = fields.find((field) => field.key === TITLE_FIELD_KEY)?.raw ?? '';
  const label = htmlToPlainText(title);
  if (isRosterRow({ title: label })) return failure('rejected', 'Roster rows cannot be copied.');
  for (const field of fields) {
    const invalid = validateFieldValue(field.kind, field.raw);
    if (invalid) return failure('rejected', invalid);
  }
  const rows = await readChannelRows(ctx.channelId);
  if (rows.some((row) => (normalizedCopyTitle(itemTitle(row)) === identity.title && isHeading(row) === Boolean(identity.section)) ||
    (identity.sourceLineage && rawValue(row, SIBLINGKEY_ATTRIBUTE_KEY).trim() === identity.sourceLineage))) {
    return failure('conflict', 'A row with this title now exists. Preview again.');
  }
  if (rows.length >= 5000) return failure('rejected', 'This runsheet has too many activities to append safely.');
  const order = rows.reduce((max, row) => Math.max(max, row.Order ?? 0), -1) + 1;
  if (order > 2_147_483_647) return failure('rejected', 'Unable to append at the end of this runsheet.');
  const section = parseSection(fields.find((field) => field.key === SECTION_FIELD_KEY)?.raw);
  if (section && endsTooEarly([...timingRows(rows), { id: 0, durationMinutes: 0, section }], new Set([0])) !== null) {
    return failure('rejected', endTooEarlyError(label));
  }
  const row: RunsheetItemRow = {
    id: NEW_ROW_CLIENT_ID,
    isNew: true,
    title,
    order,
    duration: Number(fields.find((field) => field.key === DURATION_FIELD_KEY)?.raw),
    songItemId: Number(fields.find((field) => field.key === SONG_FIELD_KEY)?.raw) || null,
    attributeValues: Object.fromEntries(fields.filter(({ key }) => key !== DURATION_FIELD_KEY && key !== SONG_FIELD_KEY).map(({ key, raw }) => [key, raw])),
    changedKeys: fields.map(({ key }) => key),
  };
  const write = await bulkWrite(ctx, [row], [], checkLease, undefined, true);
  if (!write.ok) return write.failure;
  if (!write.createdId) return failure('rock-error', SAVE_FAILED_ERROR);
  const history = await recordPlanChanges(ctx, [
    { itemId: write.createdId, fieldKey: 'activity', beforeValue: null, afterValue: label, summary: `Copied ${section ? 'section' : 'activity'} "${label}"` },
  ]);
  return { status: 'saved', itemId: write.createdId, history };
}

/**
 * Puts back the orders a failed move did store. Rock is read again first: a row that is gone stays gone, and
 * nothing is written when someone else has given one of these rows another order since.
 */
async function putOrderBack(ctx: PlanWriteContext, before: ReadonlyMap<number, RockItem>, updates: readonly OrderUpdate[]): Promise<void> {
  try {
    const now = new Map((await readChannelRows(ctx.channelId)).map((row) => [row.Id, row]));
    const held = updates.filter((update) => now.has(update.id));
    const orderOf = (row: RockItem | undefined) => row?.Order ?? 0;
    if (held.some((update) => ![update.order, orderOf(before.get(update.id))].includes(orderOf(now.get(update.id))))) return;
    const stored = held.filter((update) => orderOf(now.get(update.id)) !== orderOf(before.get(update.id)));
    if (stored.length === 0) return;
    const back = await bulkWrite(ctx, stored.map((update) => orderOnlyRow(now.get(update.id)!, orderOf(before.get(update.id)))));
    if (back.ok) return;
  } catch {
    // Said below, and the move's own failure is what the person reads.
  }
  log.warn('Could not put the order back after a failed move.', { channelId: ctx.channelId });
}

export async function runMoveActivity(
  ctx: PlanWriteContext,
  input: { itemId: number; direction: MoveDirection; baseAfterItemId?: number | null; passing?: number[]; whole?: boolean },
): Promise<ActivityActionResult> {
  const owned = await resolveOwnedItem(ctx.channelId, input.itemId);
  if (isFailure(owned)) return owned;

  const rows = await readChannelRows(ctx.channelId);
  const rosterIds = new Set(rows.filter((row) => isRosterRow({ title: row.Title })).map((row) => row.Id));
  if (input.baseAfterItemId !== undefined || input.passing) {
    // An offline move, or a step of Undo or Redo, applies only to the order it was made against, so a replay
    // (or a reorder by someone else) is reported instead of moving the activity again.
    const activities = sortRows(rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 }))).filter((row) => !rosterIds.has(row.id));
    const index = activities.findIndex((row) => row.id === input.itemId);
    const above = index > 0 ? activities[index - 1].id : null;
    const step = input.direction === 'up' ? -1 : 1;
    const movedAbove = input.baseAfterItemId !== undefined && above !== input.baseAfterItemId;
    const movedAhead = input.passing?.some((id, i) => index < 0 || activities[index + step * (i + 1)]?.id !== id);
    if (movedAbove || movedAhead) {
      // Rock changed outside V3, so nothing purged the cached plan: the reload has to read the order Rock has.
      invalidatePlanCache(ctx.channelId);
      return failure('conflict', 'The order changed since this move was made, so it was not applied.');
    }
  }
  const updates = planMove(
    rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 })),
    input.itemId,
    input.direction,
    (row) => !rosterIds.has(row.id),
    input.whole ? input.passing?.length : 1,
  );
  if (!updates || updates.length === 0) {
    return { status: 'saved', itemId: input.itemId, history: { recorded: false, reason: 'unchanged' } };
  }

  const byId = new Map(rows.map((row) => [row.Id, row]));
  const write = await bulkWrite(ctx, updates.map((update) => orderOnlyRow(byId.get(update.id)!, update.order)));
  if (!write.ok) {
    // Each row's order is a request of its own, so some may be stored: those go back to what they were.
    if (input.whole && write.failure.reason === 'rock-error') await putOrderBack(ctx, byId, updates);
    return write.failure;
  }

  const label = htmlToPlainText(itemTitle(owned));
  const history = await recordPlanChanges(ctx, [
    { itemId: input.itemId, fieldKey: 'order', beforeValue: null, afterValue: input.direction, summary: `Moved "${label}" ${input.direction}` },
  ]);
  return { status: 'saved', itemId: input.itemId, history };
}

export function snapshotOf(item: RockItem, rows: RockItem[]): ActivitySnapshot {
  const sorted = sortRows(rows.map((row) => ({ id: row.Id, order: row.Order ?? 0 })));
  const position = sorted.findIndex((row) => row.id === item.Id);
  const attributeValues: Record<string, string> = {};
  for (const key of Object.keys(item.AttributeValues ?? {})) {
    if (key === DURATION_FIELD_KEY || key === SONG_FIELD_KEY) continue;
    const value = rawValue(item, key);
    if (value) attributeValues[key] = value;
  }
  const storedSong = rawValue(item, SONG_FIELD_KEY).trim();
  const song = Number(storedSong);
  return {
    title: itemTitle(item),
    durationMinutes: normalizeDuration(rawValue(item, DURATION_FIELD_KEY)),
    songItemId: Number.isSafeInteger(song) && (song > 0 || storedSong === '0') ? song : null,
    attributeValues,
    afterItemId: position > 0 ? sorted[position - 1].id : null,
    position: Math.max(position, 0),
  };
}

export function runDuplicateActivity(ctx: PlanWriteContext, input: { itemId: number }, marker?: string): Promise<ActivityActionResult> {
  return oneAtATime(ctx, marker, () => duplicateRow(ctx, input, marker));
}

async function duplicateRow(
  ctx: PlanWriteContext,
  input: { itemId: number },
  marker?: string,
): Promise<ActivityActionResult> {
  const rows = await readChannelRows(ctx.channelId);
  const copy = async () => {
    const owned = await resolveOwnedItem(ctx.channelId, input.itemId);
    if (isFailure(owned)) return owned;
    const source = snapshotOf(owned, rows);
    // The copy is a new row, not a sibling of the original in other runsheets.
    const { SIBLINGKEY: _lineage, ...attributeValues } = source.attributeValues;
    return { content: { ...source, attributeValues }, index: positionOf(rows, owned.Id) + 1 };
  };
  // A replayed duplicate is found by its marker before its source is read: that may be deleted by now.
  if (marker) return createOnce(ctx, rows, marker, 'Duplicated', copy);

  const made = await copy();
  if (isFailure(made)) return made;
  const inserted = await insertRow(ctx, rows, made.index, made.content);
  if (!inserted.ok) return inserted.failure;
  return { status: 'saved', itemId: inserted.itemId, history: await recordMade(ctx, inserted.itemId, 'Duplicated', made.content) };
}

/** The change-log entry for a deleted activity, and for an apply's delete the link to its apply-point. */
export function recordDeleted(
  ctx: PlanWriteContext,
  itemId: number,
  title: string,
  applyPoint?: number,
  attributeValues: Record<string, string> = {},
): Promise<PlanHistoryOutcome> {
  const label = htmlToPlainText(title);
  const summary = `Deleted ${rowNoun(attributeValues)} "${label}"`;
  const entries: V3ChangeEntryInput[] = [{ itemId, fieldKey: 'activity', beforeValue: label, afterValue: null, summary }];
  if (applyPoint !== undefined) entries.push({ itemId, fieldKey: APPLY_DELETE_FIELD_KEY, afterValue: String(applyPoint), summary });
  return recordPlanChanges(ctx, entries);
}

export async function runDeleteActivity(
  ctx: PlanWriteContext,
  /** `baseFields`: the row as the person had it. One that reads otherwise in Rock by now stays. */
  input: { itemId: number; baseFields?: Record<string, string> },
  checkLease?: () => Promise<void>,
  applyPoint?: number,
  /** Runs right before the Rock delete. A returned reason refuses it. */
  beforeDelete?: () => Promise<string | null>,
): Promise<DeleteActivityResult> {
  let owned = await resolveOwnedItem(ctx.channelId, input.itemId);
  if (isFailure(owned)) return owned;

  const rows = await readChannelRows(ctx.channelId);
  if (input.baseFields) {
    const columns = await readItemColumns(ctx.channelId, owned.ContentChannelTypeId);
    const names = await unreadPeople(owned, columns);
    // Read again, last of all, so that as little as possible can come between the check and the delete.
    owned = await resolveOwnedItem(ctx.channelId, input.itemId);
    if (isFailure(owned)) return owned;
    if (changedSince(withPeople(owned, names), input.baseFields, columns).length > 0) {
      // An edit made in Rock itself leaves the cached plan as it was: the reload must show it.
      invalidatePlanCache(ctx.channelId);
      return failure('conflict', CHANGED_ITEM_ERROR);
    }
  }
  const from = restoredBy(owned, ctx.channelId);
  const restore: ActivitySnapshot = { ...snapshotOf(owned, rows), ...(from ? { restoredFrom: from } : {}) };
  const refused = await beforeDelete?.();
  if (refused) return failure('rejected', refused);
  const write = await bulkWrite(ctx, [], [owned.Id], checkLease);
  if (!write.ok) return write.failure;

  const history = await recordDeleted(ctx, owned.Id, restore.title, applyPoint, restore.attributeValues);
  return { status: 'saved', itemId: owned.Id, restore, history };
}

/** Where a restored activity goes: below the row it followed, else at its old position. */
function restoreIndex(rows: RockItem[], snapshot: ActivitySnapshot): number {
  if (snapshot.afterItemId === null) return 0;
  const anchor = positionOf(rows, snapshot.afterItemId);
  return anchor >= 0 ? anchor + 1 : Math.min(snapshot.position, rows.length);
}

/** Creates a marked activity's row in one request that already carries the pending marker. */
export async function createPendingRow(
  ctx: PlanWriteContext,
  rows: RockItem[],
  content: ActivityContent,
  index: number,
  pending: string,
  checkLease?: () => Promise<void>,
): Promise<RockItem | PlanActionFailure> {
  // Read from the channel, not a sibling row: the runsheet may be empty.
  const channel = (await rockGet(`/ContentChannels/${ctx.channelId}`, undefined, NO_CACHE)) as { ContentChannelTypeId?: number } | null;
  if (!channel?.ContentChannelTypeId) return failure('rock-error', SAVE_FAILED_ERROR);
  assertAskedChannel(channel, ctx.channelId);

  const { order, shifted } = roomAt(rows, index);
  // Run even with nothing to move: as part of a save with a new row, it repeats the edit gate and
  // keeps the channel manually ordered.
  const moved = await bulkWrite(ctx, shifted, [], checkLease);
  if (!moved.ok) return moved.failure;

  const row = {
    ContentChannelId: ctx.channelId,
    ContentChannelTypeId: channel.ContentChannelTypeId,
    Title: plainItemTitle(content.title),
    Order: order,
    ForeignKey: pending,
  };
  await checkLease?.();
  const created = (await rockPost('/ContentChannelItems', { ...row, Status: APPROVED_STATUS })) as number | { Id?: number } | null;
  const id = Number(typeof created === 'object' ? created?.Id : created);
  if (!Number.isSafeInteger(id) || id <= 0) return failure('rock-error', SAVE_FAILED_ERROR);
  return { ...row, Id: id };
}

/**
 * Saves the values the pending row does not hold yet, leaving any value already there, then
 * marks it done. A failed done mark still counts as saved when the row can be read: it stays pending,
 * and a retry finds it. 'not-saved' when the field save failed, or the row has gone; 'unknown' when
 * that read fails too.
 */
export async function finishPendingRow(
  ctx: PlanWriteContext,
  row: RockItem,
  content: ActivityContent,
  marker: string,
  checkLease?: () => Promise<void>,
): Promise<'saved' | 'not-saved' | 'unknown'> {
  const wanted: Record<string, string> = {
    ...content.attributeValues,
    [TITLE_FIELD_KEY]: content.title,
    [DURATION_FIELD_KEY]: String(content.durationMinutes),
    [SONG_FIELD_KEY]: String(content.songItemId ?? ''),
  };
  // Saving the activity title also writes the item Title, which someone may have changed on its own.
  const renamed = Boolean(row.Title) && row.Title !== plainItemTitle(content.title);
  const changedKeys = Object.keys(wanted).filter(
    (key) => wanted[key] && !rawValue(row, key) && !(renamed && key === TITLE_FIELD_KEY),
  );
  // A song written now would clear a key an earlier send stored ahead of it.
  if (changedKeys.includes(SONG_FIELD_KEY) && wanted[SONG_KEYS_FIELD_KEY] && !changedKeys.includes(SONG_KEYS_FIELD_KEY)) {
    changedKeys.push(SONG_KEYS_FIELD_KEY);
  }
  const write = await bulkWrite(
    ctx,
    [{
      ...rowFor(row),
      title: content.title,
      duration: content.durationMinutes,
      songItemId: content.songItemId,
      attributeValues: { ...content.attributeValues, [TITLE_FIELD_KEY]: content.title },
      changedKeys,
    }],
    [],
    checkLease,
    undefined,
    // Never recreate the row if it has gone: the new one would carry no marker.
    true,
  );
  if (!write.ok) return 'not-saved';
  await checkLease?.();

  try {
    await rockPatch(`/ContentChannelItems/${row.Id}`, { ForeignKey: marker });
  } catch (error) {
    log.warn('Could not mark a new activity as done:', error instanceof Error ? error.message : error);
    // A first call that was still running may have taken the row out meanwhile: then nothing is saved.
    return readItem(row.Id).then((found) => (found ? 'saved' : 'not-saved'), () => 'unknown');
  }
  return 'saved';
}

/**
 * Takes out the row a call could not fill, unless a retry has finished it since. False when an
 * incomplete row may remain; it stays pending, for a retry to finish.
 */
async function removeUnfinishedRow(ctx: PlanWriteContext, itemId: number, marker: string): Promise<boolean> {
  try {
    const row = await readItem(itemId);
    if (!row || row.ForeignKey === marker) return true;
    if ((await bulkWrite(ctx, [], [itemId])).ok) return true;
  } catch { /* Reported below. */ }
  log.warn('Could not remove an unfinished activity.', { channelId: ctx.channelId, itemId });
  return false;
}

/**
 * A restore, add or duplicate that carries a request marker. The same marker sent again answers with,
 * or finishes, the row an earlier call created, so it does not make a second one. `plan` says what the
 * row is to hold and where it goes; it fails when that can no longer be read.
 */
async function createOnce(
  ctx: PlanWriteContext,
  rows: RockItem[],
  marker: string,
  madeBy: MadeBy,
  plan: () => Placement | PlanActionFailure | Promise<Placement | PlanActionFailure>,
): Promise<ActivityActionResult> {
  try {
    const done = replayedRow(rows, marker);
    if (done) return done;

    const pending = pendingMarker(marker);
    const left = rows.find((row) => row.ForeignKey === pending);
    const planned = await plan();
    // With no source to finish it from, the unfinished row stays as it is.
    if (isFailure(planned)) return left ? failure(planned.reason, INCOMPLETE_ROW_ERROR) : planned;
    const { content, index } = planned;
    if (left) {
      // It has been on the runsheet since the earlier call, so it stays even if this save fails.
      const finished = await finishPendingRow(ctx, left, content, marker);
      if (finished !== 'saved') return failure('rock-error', finished === 'unknown' ? UNCONFIRMED_ERROR : INCOMPLETE_ROW_ERROR);
      const recorded = await latestFieldEntry(ctx.channelId, left.Id, 'activity');
      const history: PlanHistoryOutcome = recorded ? { recorded: false, reason: 'unchanged' } : await recordMade(ctx, left.Id, madeBy, content);
      return { status: 'saved', itemId: left.Id, history };
    }

    const row = await createPendingRow(ctx, rows, content, index, pending);
    if (isFailure(row)) return row;
    const finished = await finishPendingRow(ctx, row, content, marker);
    // The row may be whole, so it is left for the same key to find.
    if (finished === 'unknown') return failure('rock-error', UNCONFIRMED_ERROR);
    if (finished === 'not-saved') {
      const removed = await removeUnfinishedRow(ctx, row.Id, marker);
      return failure('rock-error', removed ? SAVE_FAILED_ERROR : INCOMPLETE_ROW_ERROR);
    }
    return { status: 'saved', itemId: row.Id, history: await recordMade(ctx, row.Id, madeBy, content) };
  } finally {
    // This call wrote, or an earlier one did and may have ended before it dropped the cached plan.
    invalidatePlanCache(ctx.channelId);
  }
}

/**
 * Recreates a deleted activity. One that was itself recreated by a restore keeps saying so in its marker: Undo gives
 * it a new row, and without this a later restore of the same version would make it a second time (issue 480).
 */
export function runRestoreActivity(ctx: PlanWriteContext, snapshot: ActivitySnapshot, marker?: string): Promise<ActivityActionResult> {
  const named = marker && snapshot.restoredFrom ? `${marker}:${restoreKey(ctx.channelId, snapshot.restoredFrom.point, snapshot.restoredFrom.itemId)}` : marker;
  const kept = named && pendingMarker(named).length <= FOREIGN_KEY_MAX ? named : marker;
  return oneAtATime(ctx, kept, () => restoreRow(ctx, snapshot, kept));
}

async function restoreRow(ctx: PlanWriteContext, snapshot: ActivitySnapshot, marker?: string): Promise<ActivityActionResult> {
  const invalid = validateNewActivity(snapshot.title, snapshot.durationMinutes);
  if (invalid) return invalid;
  for (const [key, value] of Object.entries(snapshot.attributeValues)) {
    const markup = findDisallowedMarkup(value);
    if (markup) return failure('rejected', `${key}: rich text was not sanitised: ${markup}.`);
  }

  const rows = await readChannelRows(ctx.channelId);
  if (marker) return createOnce(ctx, rows, marker, 'Restored', () => ({ content: snapshot, index: restoreIndex(rows, snapshot) }));

  const inserted = await insertRow(ctx, rows, restoreIndex(rows, snapshot), snapshot);
  if (!inserted.ok) return inserted.failure;
  return { status: 'saved', itemId: inserted.itemId, history: await recordMade(ctx, inserted.itemId, 'Restored', snapshot) };
}
