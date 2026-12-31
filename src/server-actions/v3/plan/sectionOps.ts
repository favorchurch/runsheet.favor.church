import 'server-only';

/**
 * A section change (runsheet 255) is several Rock writes that count as one. Under the per-cell locks
 * every base value is checked before the first write; a failure part way puts back what was written;
 * what was written is recorded as one version.
 */
import { HIDDEN_ATTRIBUTE_KEYS } from '@/constants/runsheetColumns';
import { htmlToPlainText } from '@/lib/richText';
import { serverLog } from '@/lib/serverLog';
import { acquireFieldLock, type FieldLock } from '@/lib/v3/fieldLock';
import { durationToStored } from '@/lib/v3/plan/duration';
import { fieldValuesEqual, validateFieldValue } from '@/lib/v3/plan/fields';
import { isStoredSection, parseSection, SECTION_FIELD_KEY, sectionToStored } from '@/lib/v3/plan/sections';
import { v3GetChangeLog, type V3ChangeLogQueryOptions } from '@/server-actions/v3/store/changeLog';
import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type PlanActionFailure,
  type PlanFieldKind,
  type PlanHistoryOutcome,
  type SaveFieldResult,
} from '@/lib/v3/plan/types';
import { endsTooEarly, endTooEarlyError } from '@/lib/v3/sections/change/timing';
import type { ApplySectionChangeInput, ApplySectionChangeResult, SectionChange, SectionFieldChange, SectionInsert } from '@/lib/v3/sections/change/types';
import type { V3ChangeEntryInput } from '@/lib/v3/store/types';
import { invalidatePlanCache } from '@/server-actions/v3/internal/planCache';
import type { DynamicAttributeColumn } from '@/types/Runsheet';
import {
  bulkWrite,
  createPendingRow,
  failure,
  FIELD_BUSY_ERROR,
  fieldConflict,
  finishPendingRow,
  isFailure,
  itemTitle,
  latestFieldEntry,
  opMarker,
  orderOnlyRow,
  pendingMarker,
  positionOf,
  readChannelRows,
  readItemColumns,
  recordPlanChanges,
  resolveOwnedItem,
  rollbackCopiedField,
  roomAt,
  SAVE_FAILED_ERROR,
  storedRaw,
  storedValue,
  timingRows,
  writeCopiedField,
  type PlanWriteContext,
  type RockItem,
  type SaveAttempt,
  type SaveTrace,
} from './operations';
import { readChannelInfo } from './sectionSummaries';

const log = serverLog('v3Sections');

export const SECTIONS_UNAVAILABLE_ERROR = 'Sections are not set up for this runsheet.';
const NOT_A_SECTION_ERROR = 'Only a section can be removed this way.';
const SECTION_HOLDS_ERROR = 'This section has people, notes or a song now. Delete it from its own menu.';

function kindOf(field: string): PlanFieldKind {
  return field === SECTION_FIELD_KEY ? 'section' : 'duration';
}

/** An empty duration is a row that stores none, as an Undo of its first one sends. */
function invalidValue({ field, value }: SectionFieldChange): string | null {
  if (!value) return null;
  if (field === SECTION_FIELD_KEY && !isStoredSection(value)) {
    const timed = /^(?:end|length):(.+)$/i.exec(value.trim());
    if (timed && timed[1].trim() && (Number(timed[1]) < 0 || Number(timed[1]) > 1440)) return 'Invalid section time.';
    return validateFieldValue('section', value, { restoring: true });
  }
  return validateFieldValue(kindOf(field), value);
}

export async function unknownValuesAllowed(channelId: number, fields: readonly SectionFieldChange[]): Promise<boolean> {
  const remaining = fields.filter(({ field, value }) => field === SECTION_FIELD_KEY && value && !isStoredSection(value));
  if (!remaining.length) return true;
  let before: V3ChangeLogQueryOptions['before'];
  do {
    const page = await v3GetChangeLog(channelId, { limit: 500, before }).catch(() => null);
    if (!page || !page.success || !page.available || !page.entries) return false;
    for (const entry of page.entries) {
      for (let i = remaining.length - 1; i >= 0; i--) {
        const field = remaining[i];
        if (entry.channelId === channelId && entry.itemId === field.itemId && entry.fieldKey === field.field && (entry.beforeValue === field.value || entry.afterValue === field.value)) remaining.splice(i, 1);
      }
    }
    if (!remaining.length) return true;
    if (page.entries.length < 500) return false;
    const last = page.entries[page.entries.length - 1];
    if (before && (last.revision > before.revision || (last.revision === before.revision && last.entryIndex >= before.entryIndex))) return false;
    before = { revision: last.revision, entryIndex: last.entryIndex };
  } while (true);
}

export function invalidChange(change: SectionChange): PlanActionFailure | null {
  const errors = [...change.fields.map(invalidValue), change.insert ? validateFieldValue('title', change.insert.title) : null];
  const error = errors.find(Boolean);
  return error ? failure('rejected', error) : null;
}

/** Every cell this change writes, or could lose: a removed row's are all of them. In one order for all callers. */
export function cellsOf(change: Pick<SectionChange, 'fields'> & { remove?: { itemId: number } }, columns: readonly DynamicAttributeColumn[]): Array<{ itemId: number; key: string }> {
  const cells = change.fields.map(({ itemId, field }) => ({ itemId, key: field }));
  if (change.remove) {
    const { itemId } = change.remove;
    const keys = new Set([TITLE_FIELD_KEY, DURATION_FIELD_KEY, SONG_FIELD_KEY, SECTION_FIELD_KEY, ...columns.map((column) => column.key)]);
    cells.push(...[...keys].map((key) => ({ itemId, key })));
  }
  return cells.sort((a, b) => a.itemId - b.itemId || a.key.localeCompare(b.key));
}

/** Whether a heading holds anything that taking it out, and putting its title and time back, would lose. */
export function holdsContent(row: RockItem, columns: readonly DynamicAttributeColumn[]): boolean {
  if (storedRaw(row, SONG_FIELD_KEY)) return true;
  return columns.some(({ key }) => {
    if (key === TITLE_FIELD_KEY || HIDDEN_ATTRIBUTE_KEYS.includes(key)) return false;
    const value = storedRaw(row, key);
    return Boolean(htmlToPlainText(value).trim()) || /<(?:img|video|audio|hr)\b/i.test(value);
  });
}

async function missingItem(ctx: PlanWriteContext, itemId: number): Promise<PlanActionFailure> {
  const owned = await resolveOwnedItem(ctx.channelId, itemId);
  return isFailure(owned) ? owned : failure('not-found', 'This activity was deleted.');
}

/** A section change run as one group of a Save (runsheet 542), which already holds the locks. */
export interface SectionInSave {
  channelLock: FieldLock;
  /** The Save's cell locks, by `itemId:field`. Cells it does not hold are taken, and released, here. */
  locks: ReadonlyMap<string, FieldLock>;
  /** Called before each write: throws when the Save has no time left. What was written is then put back. */
  guard: () => Promise<void>;
  /** Something written could not be put back, or confirmed gone. */
  onUnconfirmed: () => void;
}

/** A field that does not hold its new value yet. */
export interface Pending {
  change: SectionFieldChange;
  kind: PlanFieldKind;
  row: RockItem;
}

interface Plan {
  rows: RockItem[];
  pending: Pending[];
  /** The row an earlier send of this request finished, or began. */
  inserted: RockItem | null;
  halfMade: RockItem | null;
  /** The heading to take out, unless it is gone already. */
  removing: RockItem | null;
  /** Fields Rock already holds the new value of, with no version recording it: an earlier send died. */
  unrecorded: Pending[];
  replayBefore: Map<SectionFieldChange, string>;
}

/** Reads Rock once under the locks and checks everything before anything is written. */
async function check(
  ctx: PlanWriteContext,
  input: ApplySectionChangeInput,
  marker: string,
  columns: readonly DynamicAttributeColumn[],
  checkedTimes: boolean,
): Promise<Plan | PlanActionFailure | Extract<SaveFieldResult, { status: 'conflict' }>> {
  const rows = await readChannelRows(ctx.channelId);
  const byId = new Map(rows.map((row) => [row.Id, row]));
  const inserted = input.insert ? (rows.find((row) => row.ForeignKey === marker) ?? null) : null;
  const halfMade = input.insert ? (rows.find((row) => row.ForeignKey === pendingMarker(marker)) ?? null) : null;

  const pending: Pending[] = [];
  /** The base is out of date but Rock already holds the new value. */
  const landed: Pending[] = [];
  for (const change of input.fields) {
    const row = byId.get(change.itemId);
    if (!row) return missingItem(ctx, change.itemId);
    const kind = kindOf(change.field);
    const stored = storedValue(row, kind, change.field);
    const stale = !fieldValuesEqual(kind, stored.display, change.baseValue);
    if (fieldValuesEqual(kind, stored.display, change.value)) {
      if (stale) landed.push({ change, kind, row });
    } else if (stale) return conflictOn(ctx, { change, kind, row });
    else pending.push({ change, kind, row });
  }

  let removing: RockItem | null = null;
  if (input.remove) {
    removing = byId.get(input.remove.itemId) ?? null;
    if (!removing) {
      const gone = await resolveOwnedItem(ctx.channelId, input.remove.itemId);
      if (isFailure(gone) && gone.reason !== 'not-found') return gone;
    }
    // Renamed or retimed since: taking it out would lose what someone else did (runsheet 564).
    const expected = [
      { kind: 'title', field: TITLE_FIELD_KEY, value: input.remove.title },
      { kind: 'section', field: SECTION_FIELD_KEY, value: input.remove.section },
    ] as const;
    for (const { kind, field, value } of removing ? expected : []) {
      const stored = storedValue(removing!, kind, field);
      if (!fieldValuesEqual(kind, stored.display, value)) return (await fieldConflict(ctx, removing!.Id, kind, field, stored)) as Extract<SaveFieldResult, { status: 'conflict' }>;
    }
    if (removing && !parseSection(storedRaw(removing, SECTION_FIELD_KEY))) return failure('invalid', NOT_A_SECTION_ERROR);
    if (removing && holdsContent(removing, columns)) {
      return failure('rejected', SECTION_HOLDS_ERROR);
    }
  }

  const { insert } = input;
  if (insert && !inserted && insert.beforeItemId !== null && !byId.has(insert.beforeItemId)) return missingItem(ctx, insert.beforeItemId);

  const workLeft = pending.length > 0 || Boolean(insert && !inserted) || removing !== null;
  const unrecorded: Pending[] = [];
  const replayBefore = new Map<SectionFieldChange, string>();
  for (const item of landed) {
    const entry = await latestFieldEntry(ctx.channelId, item.row.Id, item.change.field);
    if (!entry || !fieldValuesEqual(item.kind, entry.afterValue, item.change.value)) unrecorded.push(item);
    // A version already holds it, and this is not that request sent again: another one saved it first.
    else if (workLeft && !inserted && !halfMade) return conflictOn(ctx, item);
    else if (entry.beforeValue !== null && fieldValuesEqual(item.kind, entry.beforeValue, item.change.baseValue)) replayBefore.set(item.change, entry.beforeValue);
  }

  const plan: Plan = { rows, pending, inserted, halfMade, removing, unrecorded, replayBefore };
  // A Save has judged the set times on the runsheet as all of its changes leave it, before its first write.
  if (checkedTimes) return plan;
  return tooEarly(plan, insert, await putBacks(ctx, pending)) ?? plan;
}

async function conflictOn(ctx: PlanWriteContext, { change, kind, row }: Pending): Promise<Extract<SaveFieldResult, { status: 'conflict' }>> {
  const conflict = await fieldConflict(ctx, row.Id, kind, change.field, storedValue(row, kind, change.field));
  return conflict as Extract<SaveFieldResult, { status: 'conflict' }>;
}

/**
 * The rows whose set time goes back to what this person's own last change replaced, as Undo does. What
 * was there is put back even where rows above have since grown past it.
 */
export async function putBacks(ctx: PlanWriteContext, pending: readonly Pending[]): Promise<Set<number>> {
  const ids = new Set<number>();
  for (const { change, kind, row } of pending) {
    if (kind !== 'section' || !change.value) continue;
    const entry = await latestFieldEntry(ctx.channelId, row.Id, change.field);
    if (
      entry?.actorPersonId === ctx.actor.personId &&
      fieldValuesEqual(kind, entry.beforeValue, change.value) &&
      fieldValuesEqual(kind, entry.afterValue, storedRaw(row, change.field))
    ) {
      ids.add(row.Id);
    }
  }
  return ids;
}

/** Judged on the runsheet as this change leaves it, for the headings it sets a time on. */
function tooEarly(
  { rows, pending, inserted, halfMade, removing }: Plan,
  insert: SectionInsert | undefined,
  exempt: ReadonlySet<number>,
): PlanActionFailure | null {
  const sections = new Map(pending.filter((p) => p.kind === 'section').map((p) => [p.row.Id, parseSection(p.change.value)]));
  const durations = new Map(pending.filter((p) => p.kind === 'duration').map((p) => [p.row.Id, Number(p.change.value) || 0]));
  const planned = timingRows(rows)
    .filter((row) => row.id !== removing?.Id && row.id !== halfMade?.Id)
    .map((row) => ({
      id: row.id,
      durationMinutes: durations.get(row.id) ?? row.durationMinutes,
      section: sections.has(row.id) ? sections.get(row.id) : row.section,
    }));
  const set = new Set([...sections.keys()].filter((id) => !exempt.has(id)));
  if (insert && !inserted) {
    const at = planned.findIndex((row) => row.id === insert.beforeItemId);
    planned.splice(at < 0 ? planned.length : at, 0, { id: 0, durationMinutes: 0, section: insert.section });
    set.add(0);
  }
  const bad = endsTooEarly(planned, set);
  if (bad === null) return null;
  const title = bad === 0 ? insert!.title : itemTitle(rows.find((row) => row.Id === bad)!);
  return failure('rejected', endTooEarlyError(htmlToPlainText(title)));
}

/** A field write that was sent, or may have been. */
interface Written {
  pending: Pending;
  attempt: SaveAttempt;
}

type Problem = PlanActionFailure | Extract<SaveFieldResult, { status: 'conflict' }>;

async function writeFields(
  ctx: PlanWriteContext,
  pending: readonly Pending[],
  columns: readonly DynamicAttributeColumn[],
  checkLease: () => Promise<void>,
  written: Written[],
  storedSeconds: boolean,
): Promise<Problem | null> {
  for (const item of pending) {
    const { change, kind, row } = item;
    const trace: SaveTrace = {};
    const attempt: SaveAttempt = { key: change.field, kind, before: { value: storedRaw(row, change.field) }, confirmed: false };
    try {
      const outcome = await writeCopiedField({
        ctx,
        item: row,
        kind,
        key: change.field,
        value: change.value,
        ...(storedSeconds && kind === 'duration' && change.value ? { storedForm: durationToStored(Number(change.value)) } : {}),
        columns,
        checkLease,
        // Only a writer that takes no cell lock can have changed it since it was checked.
        staleness: async (latest) => {
          const stored = storedValue(latest, kind, change.field);
          return fieldValuesEqual(kind, stored.display, change.baseValue) ? null : fieldConflict(ctx, latest.Id, kind, change.field, stored);
        },
        attempt,
        trace,
        confirmed: [],
      });
      if (!outcome.ok) return 'early' in outcome ? (outcome.early as Problem) : outcome.failure;
    } finally {
      if (trace.attempt) written.push({ pending: item, attempt: trace.attempt });
    }
  }
  return null;
}

/** Where the new heading goes among all of the runsheet's rows. */
function insertIndex(rows: RockItem[], beforeItemId: number | null): number {
  return beforeItemId === null ? rows.length : positionOf(rows, beforeItemId);
}

async function insertHeading(
  ctx: PlanWriteContext,
  plan: Plan,
  insert: SectionInsert,
  marker: string,
  checkLease: (() => Promise<void>) | undefined,
): Promise<{ id: number } | PlanActionFailure> {
  const content = { title: insert.title, durationMinutes: 0, songItemId: null, attributeValues: { [SECTION_FIELD_KEY]: sectionToStored(insert.section) } };
  const row = plan.halfMade ?? (await createPendingRow(ctx, plan.rows, content, insertIndex(plan.rows, insert.beforeItemId), pendingMarker(marker), checkLease));
  if (isFailure(row)) return row;
  const finished = await finishPendingRow(ctx, row, content, marker, checkLease);
  return finished === 'saved' ? { id: row.Id } : failure('rock-error', SAVE_FAILED_ERROR);
}

/** Takes the heading out. An error that left it gone counts as done; null means it could not be told. */
async function removeHeading(ctx: PlanWriteContext, itemId: number, checkLease: () => Promise<void>): Promise<boolean | null> {
  try {
    if ((await bulkWrite(ctx, [], [itemId], checkLease)).ok) return true;
  } catch (error) {
    log.warn('Removing a section did not answer:', error instanceof Error ? error.message : error);
  }
  try {
    return !(await readChannelRows(ctx.channelId)).some((row) => row.Id === itemId);
  } catch {
    return null;
  }
}

/**
 * Takes out the heading this request made, or began, and moves back the rows moved down for it. False
 * when something of that could not be confirmed undone.
 */
async function takeOutInsert(ctx: PlanWriteContext, plan: Plan, insert: SectionInsert, marker: string): Promise<boolean> {
  const marked = (row: RockItem) => row.ForeignKey === marker || row.ForeignKey === pendingMarker(marker);
  try {
    for (const row of (await readChannelRows(ctx.channelId)).filter(marked)) {
      await bulkWrite(ctx, [], [row.Id]).catch(() => null);
    }
    const now = await readChannelRows(ctx.channelId);
    if (now.some(marked)) return false;
    // A heading an earlier send began had already made its room.
    if (plan.halfMade) return true;
    const before = new Map(plan.rows.map((row) => [row.Id, row]));
    const moved = new Map(roomAt(plan.rows, insertIndex(plan.rows, insert.beforeItemId)).shifted.map((row) => [row.id, row.order]));
    // Only a row still where this request put it: anything else has been moved since.
    const back = now.filter((row) => moved.get(row.Id) === row.Order).map((row) => orderOnlyRow(row, before.get(row.Id)!.Order ?? 0));
    return back.length === 0 || (await bulkWrite(ctx, back)).ok;
  } catch (error) {
    log.warn('Could not take out a new section:', error instanceof Error ? error.message : error);
    return false;
  }
}

function fieldName({ change, row }: Pending): string {
  const title = htmlToPlainText(itemTitle(row)) || 'Untitled activity';
  return `${change.field === SECTION_FIELD_KEY ? 'Section time' : 'Duration'} on “${title}”`;
}

/** Puts back what was written, newest first, and says plainly whether anything remains. */
async function putBack(
  ctx: PlanWriteContext,
  input: ApplySectionChangeInput,
  plan: Plan,
  marker: string,
  written: readonly Written[],
  insertTried: boolean,
  locks: ReadonlyMap<string, FieldLock>,
  problem: Problem,
  onUnconfirmed?: () => void,
): Promise<ApplySectionChangeResult> {
  const remains: string[] = plan.unrecorded.map((pending) => `${fieldName(pending)} still holds the new value from an earlier attempt.`);
  if (insertTried && input.insert && !(await takeOutInsert(ctx, plan, input.insert, marker))) {
    remains.push(`A new section “${htmlToPlainText(input.insert.title)}” may remain, or rows may be out of order.`);
  }
  for (const { pending, attempt } of [...written].reverse()) {
    const { change, row } = pending;
    const lock = locks.get(`${row.Id}:${change.field}`);
    // A lock that was lost is taken again rather than relied on.
    const held = lock && (await lock.renew().catch(() => false)) ? lock : undefined;
    const outcome = await rollbackCopiedField(ctx, { ...attempt, itemId: row.Id, written: change.value }, held).catch(() => 'unknown' as const);
    if (outcome === 'still-held') remains.push(`${fieldName(pending)} still holds the new value.`);
    else if (outcome === 'unknown') remains.push(`${fieldName(pending)} may still hold the new value.`);
  }
  if (remains.length > 0) {
    onUnconfirmed?.();
    return failure('rock-error', `Could not save these changes, and not everything could be put back. ${remains.join(' ')} Reload the runsheet and check.`);
  }
  if (problem.status === 'conflict') return problem;
  const why = problem.reason === 'rock-error' ? 'Could not save these changes to Rock.' : problem.error;
  return failure(problem.reason, `${why} Nothing was changed.`);
}

/** The change that takes this one back. Null when a removed heading's title and time are not known. */
function inverseOf(input: ApplySectionChangeInput, plan: Plan, insertedItemId: number | null, written: readonly Written[]): SectionChange | null {
  if (input.remove && !plan.removing) return null;
  const fields = input.fields.map((change) => {
    const { itemId, field, baseValue, value } = change;
    return {
      itemId,
      field,
      baseValue: value,
      value: written.find((w) => w.pending.change.itemId === itemId && w.pending.change.field === field)?.attempt.before.value ?? plan.replayBefore.get(change) ?? (baseValue ?? ''),
    };
  });
  let insert: SectionInsert | undefined;
  if (plan.removing) {
    const next = plan.rows[positionOf(plan.rows, plan.removing.Id) + 1];
    insert = {
      beforeItemId: next?.Id ?? null,
      title: itemTitle(plan.removing),
      section: parseSection(storedRaw(plan.removing, SECTION_FIELD_KEY))!,
    };
  }
  const remove = input.insert && insertedItemId !== null ? { itemId: insertedItemId, title: input.insert.title, section: sectionToStored(input.insert.section) } : undefined;
  return { fields, ...(insert ? { insert } : {}), ...(remove ? { remove } : {}) };
}

async function record(
  ctx: PlanWriteContext,
  input: ApplySectionChangeInput,
  plan: Plan,
  written: readonly Written[],
  insertedItemId: number | null,
): Promise<PlanHistoryOutcome> {
  const saved = [
    ...plan.unrecorded.map((pending) => ({ pending, before: pending.change.baseValue ?? '' })),
    ...written.map(({ pending, attempt }) => ({ pending, before: attempt.before.value })),
  ];
  const entries: V3ChangeEntryInput[] = saved.map(({ pending: { change, row }, before }) => ({
    itemId: row.Id,
    fieldKey: change.field,
    beforeValue: before,
    afterValue: change.value,
    itemLabel: htmlToPlainText(itemTitle(row)),
  }));
  if (input.insert && insertedItemId !== null) {
    // An earlier send that made the heading, its done mark written or not, may have recorded it too.
    const recorded = (plan.inserted || plan.halfMade) && (await latestFieldEntry(ctx.channelId, insertedItemId, 'activity'));
    if (!recorded) {
      const label = htmlToPlainText(input.insert.title);
      entries.push({ itemId: insertedItemId, fieldKey: 'activity', beforeValue: null, afterValue: label, summary: `Added section "${label}"` });
    }
  }
  if (plan.removing) {
    const label = htmlToPlainText(itemTitle(plan.removing));
    entries.push({ itemId: plan.removing.Id, fieldKey: 'activity', beforeValue: label, afterValue: null, summary: `Removed section "${label}"` });
  }
  return entries.length > 0 ? recordPlanChanges(ctx, entries) : { recorded: false, reason: 'unchanged' };
}

async function runLocked(
  ctx: PlanWriteContext,
  input: ApplySectionChangeInput,
  columns: readonly DynamicAttributeColumn[],
  locks: Map<string, FieldLock>,
  channelLock: FieldLock,
  inSave?: SectionInSave,
): Promise<ApplySectionChangeResult> {
  for (const { itemId, key } of cellsOf(input, columns)) {
    const id = `${itemId}:${key}`;
    if (locks.has(id) || inSave?.locks.has(id)) continue;
    const lock = await acquireFieldLock(ctx.channelId, itemId, key);
    if (!lock) return failure('rock-error', FIELD_BUSY_ERROR);
    locks.set(id, lock);
  }
  const allLocks = new Map([...(inSave?.locks ?? []), ...locks]);
  const checkLease = async () => {
    const held = await Promise.all([channelLock, ...allLocks.values()].map((lock) => lock.renew()));
    if (held.includes(false)) throw new Error('A field lock was lost.');
    await inSave?.guard();
  };

  const marker = opMarker(`sc-${input.requestKey}`);
  const plan = await check(ctx, input, marker, columns, Boolean(inSave));
  if ('status' in plan) return plan;
  if (!(await unknownValuesAllowed(ctx.channelId, input.fields))) return failure('rejected', 'This section time could not be found in the version history. Nothing was changed.');

  const written: Written[] = [];
  let insertedItemId = plan.inserted?.Id ?? null;
  let insertTried = false;
  let problem: Problem | null;
  try {
    await checkLease();
    problem = await writeFields(ctx, plan.pending, columns, checkLease, written, Boolean(inSave));
    if (!problem && input.insert && insertedItemId === null) {
      insertTried = true;
      const made = await insertHeading(ctx, plan, input.insert, marker, inSave ? checkLease : undefined);
      if ('id' in made) insertedItemId = made.id;
      else problem = made;
    }
    // Last, since it is the one step that cannot be put back as it was.
    if (!problem && plan.removing) {
      await checkLease();
      const removed = await removeHeading(ctx, plan.removing.Id, checkLease);
      if (removed === null) {
        // The rest is in Rock and stays, so it is recorded.
        if (written.length > 0) await record(ctx, input, { ...plan, removing: null }, written, insertedItemId);
        const rest = written.length > 0 ? ' The other changes were saved.' : '';
        inSave?.onUnconfirmed();
        return failure('rock-error', `It could not be confirmed that “${htmlToPlainText(itemTitle(plan.removing))}” was removed.${rest} Reload the runsheet and check.`);
      }
      if (!removed) problem = failure('rock-error', SAVE_FAILED_ERROR);
    }
  } catch (error) {
    log.warn('A section change failed part way:', error instanceof Error ? error.message : error);
    problem = failure('rock-error', SAVE_FAILED_ERROR);
  } finally {
    // Also covers a heading an earlier send made and may have ended before dropping the cached plan.
    invalidatePlanCache(ctx.channelId);
  }
  if (problem) return putBack(ctx, input, plan, marker, written, insertTried, allLocks, problem, inSave?.onUnconfirmed);

  return {
    status: 'saved',
    saved: input.fields.map(({ itemId, field, value }) => ({ itemId, field, value })),
    insertedItemId,
    inverse: inverseOf(input, plan, insertedItemId, written),
    history: await record(ctx, input, plan, written, insertedItemId),
  };
}

export async function runSectionChange(ctx: PlanWriteContext, input: ApplySectionChangeInput, inSave?: SectionInSave): Promise<ApplySectionChangeResult> {
  const invalid = invalidChange(input);
  if (invalid) return invalid;

  // One section change at a time on a runsheet, so a request sent twice at once cannot add two headings.
  const channelLock = inSave?.channelLock ?? (await acquireFieldLock(ctx.channelId, 0, 'section-change'));
  if (!channelLock) return failure('rock-error', FIELD_BUSY_ERROR);
  const locks = new Map<string, FieldLock>();
  try {
    const channel = await readChannelInfo(ctx.channelId);
    if (!channel) return failure('rock-error', SAVE_FAILED_ERROR);
    const columns = await readItemColumns(ctx.channelId, channel.typeId);
    if (!columns.some((column) => column.key === SECTION_FIELD_KEY)) return failure('rejected', SECTIONS_UNAVAILABLE_ERROR);
    return await runLocked(ctx, input, columns, locks, channelLock, inSave);
  } finally {
    await Promise.all([...locks.values()].map((release) => release()));
    if (!inSave) await channelLock();
  }
}
