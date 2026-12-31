import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type ActivitySnapshot,
  type ApplyOfflineBatchResult,
  type MoveDirection,
  type OfflineOp,
  type OfflineOpResult,
  type PlanFailureReason,
  type ServicePlan,
} from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { activityTitle, fieldLabel, isHeldBack, orderAfterMoves } from './draft';
import { toCachedServicePlan } from './store';
import type {
  CachedServicePlan,
  ConflictCard,
  DeletedConflictCard,
  DraftField,
  DraftMove,
  FieldConflictCard,
  MovedConflictCard,
  OfflineDraft,
  OfflineReview,
  RestoreData,
} from './types';

/**
 * Reconnect reconciliation (SPEC "Offline and reconciliation", M25 to M28). Offline changes go to
 * applyOfflineBatch in one request, each with the value it was made against, so the server writes
 * only what nobody else touched. What comes back as a conflict becomes a card for the person to
 * decide; nothing is overwritten until they choose. Nothing here touches React or storage.
 */

export interface OfflineTransport {
  applyBatch(ops: OfflineOp[]): Promise<ApplyOfflineBatchResult>;
  /** The plan as Rock holds it now, or null when it cannot be read. */
  loadPlan(): Promise<ServicePlan | CachedServicePlan | null>;
}

/** Prepares a value for sending (rich text is sanitised in the browser before it leaves). */
export type PrepareValue = (field: string, value: string) => string;

export type SyncKind = 'synced' | 'review' | 'failed' | 'access';

export interface SyncOutcome {
  kind: SyncKind;
  /** What stays on the device, or null when everything is done. */
  draft: OfflineDraft | null;
  /** This person's changes that reached Rock in this step. */
  synced: number;
  /** Fields that fail a client check (an empty title, a value too long): never sent, handed back to live editing. */
  leftovers: DraftField[];
  /**
   * Fields Rock refused for good (the field can no longer be edited, the value is not accepted).
   * Trying again cannot help, so they go back to live editing, where the refusal shows as Not saved.
   */
  rejected: DraftField[];
}

type Result = OfflineOpResult['result'];

/** Refusals that sending again cannot change. A network or Rock error can. */
const PERMANENT: ReadonlySet<PlanFailureReason> = new Set(['invalid', 'rejected', 'unauthorized']);

const isInvalid = isHeldBack;
const isPermanent = (result: Result | undefined) => result?.status === 'failed' && PERMANENT.has(result.reason);

/** The batch was refused before any op ran: edit access changed, or the runsheet is gone or hidden. */
function refusedAtGate(res: ApplyOfflineBatchResult, opCount: number): boolean {
  return (
    !res.success &&
    Boolean(res.error) &&
    res.results.length === opCount &&
    res.results.every((r) => r.result.status === 'failed' && (r.result.reason === 'unauthorized' || r.result.reason === 'not-found'))
  );
}

/** Most ops one applyOfflineBatch takes (MAX_OFFLINE_OPS in src/server-actions/v3/plan/schemas.ts). */
export const BATCH_LIMIT = 200;

/**
 * Sends the ops in order, at most BATCH_LIMIT per request, so a long offline session still goes out.
 * A refusal at the gate or a network failure on the first request is reported as such. One on a
 * later request stops there: the ops already sent keep their results and the rest come back
 * without one, so they stay on the device for Try again.
 */
async function sendOps(transport: OfflineTransport, ops: OfflineOp[]): Promise<ApplyOfflineBatchResult | 'gate'> {
  const results: OfflineOpResult[] = [];
  let error: string | undefined;
  for (let start = 0; start < ops.length; start += BATCH_LIMIT) {
    const chunk = ops.slice(start, start + BATCH_LIMIT);
    let res: ApplyOfflineBatchResult;
    try {
      res = await transport.applyBatch(chunk);
    } catch (err) {
      if (start === 0) throw err;
      break;
    }
    if (refusedAtGate(res, chunk.length)) {
      if (start === 0) return 'gate';
      break;
    }
    results.push(...res.results);
    if (!res.success) error = res.error ?? error;
    if (res.results.length < chunk.length) break;
  }
  return { success: !error && results.length === ops.length, error, results };
}

function orderOf(plan: Pick<CachedServicePlan, 'activities'>): number[] {
  return plan.activities.map((a) => a.id);
}

/** Up to four titles around an activity: two before, itself, one after. */
export function around(order: readonly number[], itemId: number, title: (id: number) => string): string[] {
  const index = order.indexOf(itemId);
  if (index < 0) return [title(itemId)];
  return order.slice(Math.max(0, index - 2), index + 2).map(title);
}

/** Changes others made between the base and the fresh plan, leaving out this person's own. */
export function countOthersChanges(
  base: CachedServicePlan,
  fresh: CachedServicePlan | null,
  mine: { fields: Set<string>; items: Set<number> },
): number {
  if (!fresh) return 0;
  const baseById = new Map(base.activities.map((a) => [a.id, a]));
  const freshIds = new Set(fresh.activities.map((a) => a.id));
  let count = 0;
  for (const activity of fresh.activities) {
    const before = baseById.get(activity.id);
    if (!before) {
      count += 1;
      continue;
    }
    const keys = new Set([...Object.keys(before.fields), ...Object.keys(activity.fields)]);
    for (const key of keys) {
      if ((before.fields[key] ?? '') !== (activity.fields[key] ?? '') && !mine.fields.has(`${activity.id}|${key}`)) count += 1;
    }
  }
  for (const activity of base.activities) if (!freshIds.has(activity.id) && !mine.items.has(activity.id)) count += 1;
  // A reorder by someone else counts once.
  const kept = (order: number[]) => order.filter((id) => baseById.has(id) && freshIds.has(id) && !mine.items.has(id));
  if (kept(orderOf(base)).join() !== kept(orderOf(fresh)).join()) count += 1;
  return count;
}

function fieldCard(field: DraftField, result: Extract<Result, { status: 'conflict' }>, base: CachedServicePlan): FieldConflictCard {
  const activity = base.activities.find((a) => a.id === field.itemId);
  return {
    id: `f-${field.opId}`,
    kind: 'field',
    itemId: field.itemId,
    title: activityTitle(activity),
    field: field.field,
    fieldLabel: fieldLabel(base, field.field),
    mine: field.value,
    theirs: result.theirs,
    by: result.by ? { name: result.by.displayName, at: result.by.changedAt || undefined } : undefined,
  };
}

/** How the activity was, from the plan the offline changes were made against. */
function restoreData(itemId: number, base: CachedServicePlan): RestoreData | null {
  const order = orderOf(base);
  const index = order.indexOf(itemId);
  const activity = base.activities[index];
  if (!activity) return null;
  const attributeValues: Record<string, string> = {};
  for (const [key, value] of Object.entries(activity.fields)) {
    if (key !== TITLE_FIELD_KEY && key !== DURATION_FIELD_KEY && key !== SONG_FIELD_KEY) attributeValues[key] = value;
  }
  return {
    title: activity.fields[TITLE_FIELD_KEY] ?? activity.title,
    durationMinutes: activity.durationMinutes,
    songItemId: activity.songItemId,
    attributeValues,
    position: index,
    afterIds: order.slice(0, index).reverse(),
  };
}

function deletedCard(
  itemId: number,
  fields: Array<Pick<DraftField, 'opId' | 'field' | 'value'>>,
  base: CachedServicePlan,
): DeletedConflictCard | null {
  const restore = restoreData(itemId, base);
  if (!restore) return null;
  return {
    id: `d-${fields[0].opId}`.slice(0, 60),
    kind: 'deleted',
    itemId,
    title: activityTitle(base.activities.find((a) => a.id === itemId)),
    changes: fields.map((f) => ({ field: f.field, label: fieldLabel(base, f.field), value: f.value })),
    durationMinutes: restore.durationMinutes,
    restore,
  };
}

function movedCard(
  itemId: number,
  opId: string,
  myOrder: number[],
  fresh: CachedServicePlan | null,
  base: CachedServicePlan,
): MovedConflictCard {
  const titles = new Map<number, string>();
  for (const a of base.activities) titles.set(a.id, activityTitle(a));
  for (const a of fresh?.activities ?? []) titles.set(a.id, activityTitle(a));
  const title = (id: number) => titles.get(id) ?? 'Untitled activity';
  const index = myOrder.indexOf(itemId);
  return {
    id: `m-${opId}`,
    kind: 'moved',
    itemId,
    title: title(itemId),
    afterIds: index > 0 ? myOrder.slice(0, index).reverse() : [],
    mineOrder: around(myOrder, itemId, title),
    theirsOrder: around(fresh ? orderOf(fresh) : orderOf(base), itemId, title),
  };
}

const isKey = (field: Pick<DraftField, 'field'>) => field.field === SONG_KEYS_FIELD_KEY;

const songOf = (fields: readonly DraftField[], itemId: number) => fields.find((f) => f.itemId === itemId && f.field === SONG_FIELD_KEY);

/** The rows a review card asks a song about. */
const songCards = (cards: readonly ConflictCard[]) => cards.flatMap((card) => (card.kind === 'field' && card.field === SONG_FIELD_KEY ? [card] : []));

function fieldOp(field: DraftField, prepare: PrepareValue): OfflineOp {
  return { opId: field.opId, kind: 'saveField', itemId: field.itemId, field: field.field, baseValue: field.base, value: prepare(field.field, field.value) };
}

/**
 * Sends keys whose song has just been stored. Storing the song cleared the key in Rock, so each goes
 * over the empty one, unless Rock still holds the key it was typed on. `sent` carries the bases used;
 * a key with no result was not answered.
 */
async function sendKeys(keys: readonly DraftField[], transport: OfflineTransport, prepare: PrepareValue) {
  if (keys.length === 0) return { sent: [] as DraftField[], results: new Map<string, Result>() };
  const loaded = await transport.loadPlan().catch(() => null);
  const activities = loaded ? toCachedServicePlan(loaded).activities : [];
  const sent = keys.map((key) => {
    const held = activities.find((a) => a.id === key.itemId)?.fields[SONG_KEYS_FIELD_KEY] ?? '';
    return held === (key.base ?? '') ? key : { ...key, base: '' };
  });
  const res = await sendOps(transport, sent.map((key) => fieldOp(key, prepare))).catch(() => null);
  return { sent, results: new Map(res && res !== 'gate' ? res.results.map((r) => [r.opId, r.result]) : []) };
}

function emptyReview(): OfflineReview {
  return { synced: 0, others: 0, othersBy: [], cards: [], decisions: {}, applied: [] };
}

function settle(draft: OfflineDraft, patch: Partial<OfflineDraft>): OfflineDraft {
  return { ...draft, ...patch, updatedAt: new Date().toISOString() };
}

function outcome(kind: SyncKind, draft: OfflineDraft | null, extra: Partial<SyncOutcome> = {}): SyncOutcome {
  return { kind, draft, synced: 0, leftovers: [], rejected: [], ...extra };
}

/**
 * Sends everything made offline in one batch. Clean changes sync at once; conflicts become cards
 * (review); a refusal at the gate sends nothing (access); a network or Rock failure keeps every
 * change on the device (failed). Whatever stays is rebased on the plan Rock holds now.
 */
export async function syncDraft(
  draft: OfflineDraft,
  transport: OfflineTransport,
  prepare: PrepareValue = (_f, v) => v,
): Promise<SyncOutcome> {
  const invalid = draft.fields.filter(isInvalid);
  const sendable = draft.fields.filter((f) => !isInvalid(f));
  const review = draft.review ?? emptyReview();
  // A key follows its song: with a song change it waits for that song to be stored, and while a card
  // asks about the song it waits for the answer.
  const asked = new Set(songCards(review.cards).map((card) => card.itemId));
  const held = sendable.filter((f) => isKey(f) && asked.has(f.itemId));
  const waiting = sendable.filter((f) => isKey(f) && !asked.has(f.itemId) && songOf(sendable, f.itemId));
  const first = sendable.filter((f) => !held.includes(f) && !waiting.includes(f));
  const ops: OfflineOp[] = [
    ...first.map((f) => fieldOp(f, prepare)),
    ...draft.moves.map(
      (m): OfflineOp => ({ opId: m.opId, kind: 'move', itemId: m.itemId, direction: m.direction, baseAfterItemId: m.baseAfterItemId }),
    ),
  ];

  if (ops.length === 0) {
    if (review.cards.length > 0)
      return outcome('review', settle(draft, { status: 'review', failedStage: undefined, fields: held }), { leftovers: invalid });
    return outcome('synced', null, { leftovers: invalid });
  }

  let res: ApplyOfflineBatchResult | 'gate';
  try {
    res = await sendOps(transport, ops);
  } catch {
    return outcome('failed', settle(draft, { status: 'failed', failedStage: 'sync' }));
  }
  if (res === 'gate') return outcome('access', settle(draft, { status: 'access', failedStage: undefined }));
  if (res.results.length === 0) return outcome('failed', settle(draft, { status: 'failed', failedStage: 'sync' }));

  const loaded = await transport.loadPlan().catch(() => null);
  const fresh = loaded ? toCachedServicePlan(loaded) : null;
  const byOp = new Map(res.results.map((r) => [r.opId, r.result]));
  const cards: ConflictCard[] = [];
  const keepFields: DraftField[] = [];
  const keepMoves: DraftMove[] = [];
  const rejected: DraftField[] = [];
  const deleted = new Map<number, DraftField[]>();
  let synced = 0;

  const songResult = (itemId: number) => byOp.get(songOf(first, itemId)!.opId);
  const after = await sendKeys(waiting.filter((f) => songResult(f.itemId)?.status === 'saved'), transport, prepare);
  for (const field of [...first, ...waiting]) {
    const follows = waiting.includes(field);
    const key = after.sent.find((one) => one.opId === field.opId);
    // A key that was not sent goes where its song went.
    const result = key ? after.results.get(key.opId) : follows ? songResult(field.itemId) : byOp.get(field.opId);
    if (result?.status === 'saved') synced += 1;
    else if (result?.status === 'conflict') {
      if (follows && !key) held.push(field);
      else cards.push(fieldCard(key ?? field, result, draft.base));
    } else if (result?.status === 'failed' && result.reason === 'not-found')
      deleted.set(field.itemId, [...(deleted.get(field.itemId) ?? []), field]);
    else if (isPermanent(result)) rejected.push(field);
    else keepFields.push(key ?? field);
  }

  const myOrder = orderAfterMoves(orderOf(draft.base), draft.moves);
  const movedConflicts = new Map<number, string>();
  const movedSaved = new Set<number>();
  for (const move of draft.moves) {
    const result = byOp.get(move.opId);
    if (result?.status === 'saved') movedSaved.add(move.itemId);
    else if (result?.status === 'failed' && result.reason === 'conflict') {
      if (!movedConflicts.has(move.itemId)) movedConflicts.set(move.itemId, move.opId);
    } else if (result?.status === 'failed' && (result.reason === 'not-found' || PERMANENT.has(result.reason))) {
      // Moved here, deleted or refused by Rock: a move alone leaves nothing to keep.
    } else keepMoves.push(move);
  }
  synced += [...movedSaved].filter((id) => !movedConflicts.has(id)).length;
  for (const [itemId, opId] of movedConflicts) cards.push(movedCard(itemId, opId, myOrder, fresh, draft.base));
  for (const [itemId, fields] of deleted) {
    const card = deletedCard(itemId, fields, draft.base);
    if (card) cards.push(card);
  }

  const mine = {
    fields: new Set(draft.fields.map((f) => `${f.itemId}|${f.field}`)),
    items: new Set([...draft.moves.map((m) => m.itemId), ...deleted.keys()]),
  };
  const nextReview: OfflineReview = {
    ...review,
    synced: review.synced + synced,
    others: review.others + countOthersChanges(draft.base, fresh, mine),
    cards: [...review.cards, ...cards],
  };
  // What stays is shown and counted against the plan Rock holds now.
  const base = fresh ?? draft.base;

  if (keepFields.length > 0 || keepMoves.length > 0) {
    return outcome(
      'failed',
      settle(draft, {
        status: 'failed',
        failedStage: 'sync',
        base,
        fields: [...keepFields, ...held, ...invalid],
        moves: keepMoves,
        review: nextReview,
      }),
      {
        synced,
        rejected,
      },
    );
  }
  if (nextReview.cards.length > 0) {
    return outcome('review', settle(draft, { status: 'review', failedStage: undefined, base, fields: held, moves: [], review: nextReview }), {
      synced,
      leftovers: invalid,
      rejected,
    });
  }
  return outcome('synced', null, { synced, leftovers: invalid, rejected });
}

/** Move steps that put an activity directly after `afterItemId` (null: first) in `order`. */
export function movesToPlace(
  order: readonly number[],
  itemId: number,
  afterItemId: number | null,
): Array<{ direction: MoveDirection; baseAfterItemId: number | null }> {
  let current = [...order];
  let index = current.indexOf(itemId);
  if (index < 0) return [];
  const without = current.filter((id) => id !== itemId);
  let target: number;
  if (afterItemId === null) target = 0;
  else {
    const anchor = without.indexOf(afterItemId);
    if (anchor < 0) return [];
    target = anchor + 1;
  }
  const steps: Array<{ direction: MoveDirection; baseAfterItemId: number | null }> = [];
  while (index !== target) {
    const direction: MoveDirection = index > target ? 'up' : 'down';
    steps.push({ direction, baseAfterItemId: index > 0 ? current[index - 1] : null });
    const swap = direction === 'up' ? index - 1 : index + 1;
    [current[index], current[swap]] = [current[swap], current[index]];
    current = [...current];
    index = swap;
  }
  return steps;
}

/** Recreates an activity someone deleted, with this person's offline changes, where it was. */
export function restoreSnapshot(
  card: DeletedConflictCard,
  fresh: Pick<CachedServicePlan, 'activities'>,
  /** Activities already brought back, deleted id to new id: one can sit after another. */
  restored: ReadonlyMap<number, number> = new Map(),
): ActivitySnapshot {
  const { restore } = card;
  const attributeValues: Record<string, string> = { ...restore.attributeValues };
  let { title, durationMinutes, songItemId } = restore;
  for (const change of card.changes) {
    if (change.field === TITLE_FIELD_KEY) title = change.value;
    else if (change.field === DURATION_FIELD_KEY) durationMinutes = Number(change.value) || 0;
    else if (change.field === SONG_FIELD_KEY) songItemId = Number(change.value) || null;
    else attributeValues[change.field] = change.value;
  }
  // The key the activity had belongs to the song it had.
  if (songItemId !== restore.songItemId && !card.changes.some((change) => change.field === SONG_KEYS_FIELD_KEY)) {
    delete attributeValues[SONG_KEYS_FIELD_KEY];
  }
  const held = new Set([...orderOf(fresh), ...restored.values()]);
  const afterItemId = restore.afterIds.map((id) => restored.get(id) ?? id).find((id) => held.has(id)) ?? null;
  return { title, durationMinutes, songItemId, attributeValues, afterItemId, position: restore.position };
}

/**
 * The batch that brings a deleted activity back: an add with an op id fixed by the card, then its
 * fields on the new row. Rock marks the row with the op id, so a batch sent again after a lost answer
 * or a closed tab finds that row instead of adding a second one, and its field saves resolve as
 * unchanged. Every send of one card uses the same ids.
 */
export function restoreOps(
  cardId: string,
  snapshot: ActivitySnapshot,
  prepare: PrepareValue,
  /** Fields the person changed offline: sent even when emptied, so a column default does not stay. */
  changed: ReadonlySet<string> = new Set(),
): OfflineOp[] {
  const clientId = `${cardId}-r`.slice(0, 64);
  const fields: Array<[string, string]> = Object.entries(snapshot.attributeValues).filter(
    ([field, value]) => field !== TITLE_FIELD_KEY && field !== DURATION_FIELD_KEY && field !== SONG_FIELD_KEY && (value !== '' || changed.has(field)),
  );
  if (snapshot.songItemId) fields.push([SONG_FIELD_KEY, String(snapshot.songItemId)]);
  // The key after its song: writing a song clears the key.
  fields.sort(([a], [b]) => Number(a === SONG_KEYS_FIELD_KEY) - Number(b === SONG_KEYS_FIELD_KEY));
  return [
    {
      opId: clientId,
      kind: 'add',
      clientId,
      afterItemId: snapshot.afterItemId,
      title: prepare(TITLE_FIELD_KEY, snapshot.title),
      durationMinutes: snapshot.durationMinutes,
    },
    ...fields.map(
      ([field, value], i): OfflineOp => ({
        opId: `${cardId}-f${i}`.slice(0, 64),
        kind: 'saveField',
        itemId: clientId,
        field,
        baseValue: '',
        value: prepare(field, value),
      }),
    ),
  ];
}

function failedApply(draft: OfflineDraft, review: OfflineReview): SyncOutcome {
  return outcome('failed', settle(draft, { status: 'failed', failedStage: 'apply', review }));
}

/**
 * Applies the person's decisions: their side of a field is written over the other person's,
 * a deleted activity comes back with their change, a moved one goes where they put it. "Theirs"
 * needs nothing sent. Any failure keeps every choice and change on the device. Changes typed
 * while the review waited stay on the device as offline changes to send next (status local).
 * `onProgress` persists a step that reached Rock (a restore) before the next one runs.
 */
export async function applyDecisions(
  draft: OfflineDraft,
  transport: OfflineTransport,
  prepare: PrepareValue = (_f, v) => v,
  onProgress?: (draft: OfflineDraft) => Promise<void> | void,
  /** True once the person discarded the changes: nothing more is sent. */
  stopped: () => boolean = () => false,
): Promise<SyncOutcome> {
  const review = draft.review ?? emptyReview();
  if (review.cards.some((card) => !review.decisions[card.id])) return outcome(draft.status === 'failed' ? 'failed' : 'review', draft);

  const loaded = await transport.loadPlan().catch(() => null);
  if (!loaded) return failedApply(draft, review);
  const fresh = toCachedServicePlan(loaded);

  const mineCards = review.cards.filter((card) => review.decisions[card.id] === 'mine');
  const applied = new Set(review.applied);
  const restoring = new Set(review.restoring);
  /** Activities brought back, old id to new id (this run and earlier ones), so a move can still sit after them. */
  const freshHeld = new Set(orderOf(fresh));
  // Brought back in an earlier run and still in Rock (one deleted since is no anchor any more).
  const restored = new Map<number, number>(
    Object.entries(review.restoredIds ?? {})
      .map(([id, to]): [number, number] => [Number(id), to])
      .filter(([, to]) => freshHeld.has(to)),
  );
  let restoredNow = false;
  const progress = (): OfflineReview => ({
    ...review,
    applied: [...applied],
    restoring: [...restoring],
    restoredIds: Object.fromEntries(restored),
  });
  const rejected: DraftField[] = [];
  let current: OfflineDraft = draft;
  let synced = 0;

  for (const card of mineCards) {
    if (card.kind !== 'deleted' || applied.has(card.id)) continue;
    const ops = restoreOps(card.id, restoreSnapshot(card, fresh, restored), prepare, new Set(card.changes.map((c) => c.field)));
    if (!restoring.has(card.id)) {
      // Kept on the device before it goes out: from here the card stays "mine" (see OfflineReview).
      restoring.add(card.id);
      current = settle(current, { review: progress() });
      await onProgress?.(current);
    }
    if (stopped()) return failedApply(current, progress());
    let res: ApplyOfflineBatchResult | 'gate';
    try {
      res = await sendOps(transport, ops);
    } catch {
      return failedApply(current, progress());
    }
    if (res === 'gate') return outcome('access', settle(current, { status: 'access', review: progress() }), { synced });
    const byOp = new Map(res.results.map((r) => [r.opId, r.result]));
    const added = byOp.get(ops[0].opId);
    if (added?.status !== 'saved') {
      // Refused for good (the batch, or the activity as it was): nothing was added and Try again cannot
      // help, so the card is asked again. A Rock error may still have left a row: it stays on "mine".
      if (!added || isPermanent(added) || (added.status === 'failed' && added.reason === 'not-found')) {
        restoring.delete(card.id);
        const { [card.id]: _dropped, ...decisions } = review.decisions;
        void _dropped;
        return outcome('review', settle(current, { status: 'review', failedStage: undefined, review: { ...progress(), decisions } }), {
          synced,
        });
      }
      return failedApply(current, progress());
    }
    const itemId = added.itemId;
    // A field the new row already holds another value for (a column default, or an edit since a lost
    // answer): the person chose their version of this activity, so it is written over that value.
    const again: OfflineOp[] = [];
    for (const op of ops.slice(1)) {
      const result = byOp.get(op.opId);
      if (op.kind === 'saveField' && result?.status === 'conflict')
        again.push({ ...op, opId: `${op.opId}b`.slice(0, 64), baseValue: result.theirs });
    }
    if (again.length > 0) {
      let res2: ApplyOfflineBatchResult | 'gate';
      try {
        res2 = await sendOps(transport, again.map((op) => (op.kind === 'saveField' ? { ...op, itemId } : op)));
      } catch {
        return failedApply(current, progress());
      }
      if (res2 === 'gate') return outcome('access', settle(current, { status: 'access', review: progress() }), { synced });
      for (const r of res2.results) byOp.set(r.opId.replace(/b$/, ''), r.result);
    }
    // A field Rock could not write yet: send the card again (the add is found by its marker).
    const unsent = ops.slice(1).filter((op) => {
      const result = byOp.get(op.opId);
      return !result || (result.status === 'failed' && !PERMANENT.has(result.reason));
    });
    if (unsent.length > 0) return failedApply(current, progress());
    for (const op of ops.slice(1)) {
      // Refused for good: back to live editing on the restored row. A conflict is a newer edit: it stays.
      if (op.kind === 'saveField' && isPermanent(byOp.get(op.opId)))
        rejected.push({ opId: op.opId, key: `${itemId}|${op.field}`, itemId, field: op.field, base: '', value: op.value });
    }
    applied.add(card.id);
    restoring.delete(card.id);
    restored.set(card.itemId, itemId);
    restoredNow = true;
    synced += 1;
    current = settle(current, { review: progress() });
    await onProgress?.(current);
  }

  // A restore changed the order: read it again so moves are worked out against what Rock holds.
  const reloaded = restoredNow ? await transport.loadPlan().catch(() => null) : null;
  // Moves worked out against a plan without the restored rows would go to the wrong place.
  if (restoredNow && !reloaded) return failedApply(current, progress());
  const latest = reloaded ? toCachedServicePlan(reloaded) : fresh;
  const freshOrder = orderOf(latest);
  const freshIds = new Set(freshOrder);
  const ops: OfflineOp[] = [];
  const opCard = new Map<string, ConflictCard>();
  const newCards: ConflictCard[] = [];
  const pendingCards = new Set<string>();
  /** Rock's order once the moves before this one are applied: each card's steps are worked out against it. */
  let working = freshOrder;
  for (const card of mineCards) {
    if (card.kind === 'field') {
      if (!freshIds.has(card.itemId)) {
        // Deleted since the card was made: ask again, as edited here and deleted by someone else.
        const its = card.field === SONG_FIELD_KEY ? current.fields.filter((f) => isKey(f) && f.itemId === card.itemId) : [];
        const again = deletedCard(card.itemId, [{ opId: card.id, field: card.field, value: card.mine }, ...its], draft.base);
        if (again) {
          newCards.push({ ...again, by: undefined });
          current = settle(current, { fields: current.fields.filter((f) => !its.includes(f)) });
        }
        continue;
      }
      const opId = `${card.id}-a`.slice(0, 64);
      ops.push({
        opId,
        kind: 'saveField',
        itemId: card.itemId,
        field: card.field,
        baseValue: card.theirs,
        value: prepare(card.field, card.mine),
      });
      opCard.set(opId, card);
      pendingCards.add(card.id);
    } else if (card.kind === 'moved') {
      // After the nearest activity above it in this person's order that Rock still has.
      const anchor = card.afterIds.map((id) => restored.get(id) ?? id).find((id) => freshIds.has(id)) ?? null;
      const steps = movesToPlace(working, card.itemId, anchor);
      // Already where this person put it. An activity Rock no longer has is not counted as synced.
      if (steps.length === 0 && freshIds.has(card.itemId)) synced += 1;
      const moves = steps.map((step, i) => ({ opId: `${card.id}-${i}`.slice(0, 64), itemId: card.itemId, ...step }));
      for (const move of moves) {
        ops.push({ kind: 'move', ...move });
        opCard.set(move.opId, card);
        pendingCards.add(card.id);
      }
      working = orderAfterMoves(working, moves);
    }
  }

  const keepCards: ConflictCard[] = [];
  if (ops.length > 0) {
    if (stopped()) return failedApply(current, progress());
    let res: ApplyOfflineBatchResult | 'gate';
    try {
      res = await sendOps(transport, ops);
    } catch {
      return failedApply(current, progress());
    }
    if (res === 'gate') return outcome('access', settle(current, { status: 'access' }), { synced });
    const byOp = new Map(res.results.map((r) => [r.opId, r.result]));
    const settled = new Set<string>();
    const failedCards = new Set<string>();
    for (const op of ops) {
      const card = opCard.get(op.opId)!;
      const result = byOp.get(op.opId);
      if (result?.status === 'saved' || settled.has(card.id)) continue;
      settled.add(card.id);
      if (result?.status === 'conflict' && card.kind === 'field') {
        newCards.push({
          ...card,
          id: `${card.id}r`.slice(0, 60),
          theirs: result.theirs,
          by: result.by ? { name: result.by.displayName, at: result.by.changedAt || undefined } : undefined,
        });
      } else if (result?.status === 'failed' && result.reason === 'conflict' && card.kind === 'moved') {
        // Someone moved it again meanwhile: ask again. Later steps of the same card fail the same way.
        newCards.push({
          ...card,
          id: `${card.id}r`.slice(0, 60),
          theirsOrder: around(freshOrder, card.itemId, (id) => activityTitle(latest.activities.find((a) => a.id === id))),
        });
      } else if (result?.status === 'failed' && result.reason === 'not-found') {
        // Gone since: nothing left to apply it to.
      } else if (isPermanent(result)) {
        if (card.kind === 'field')
          rejected.push({
            opId: card.id,
            key: `${card.itemId}|${card.field}`,
            itemId: card.itemId,
            field: card.field,
            base: card.theirs,
            value: card.mine,
          });
      } else failedCards.add(card.id);
    }
    for (const card of mineCards) if (failedCards.has(card.id)) keepCards.push(card);
    synced += [...pendingCards].filter((id) => !settled.has(id)).length;

    // The keys held for a song card: sent once it is stored, gone with a song that cannot be.
    const songs = songCards(mineCards).filter((card) => pendingCards.has(card.id));
    const keysOf = (cards: typeof songs) => current.fields.filter((f) => isKey(f) && cards.some((card) => card.itemId === f.itemId));
    const refused = keysOf(songs.filter((card) => isPermanent(byOp.get(`${card.id}-a`.slice(0, 64)))));
    rejected.push(...refused);
    const after = await sendKeys(keysOf(songs.filter((card) => !settled.has(card.id))), transport, prepare);
    const done = new Set(refused.map((f) => f.opId));
    for (const key of after.sent) {
      const result = after.results.get(key.opId);
      if (result?.status === 'saved') synced += 1;
      else if (result?.status === 'conflict') newCards.push(fieldCard(key, result, latest));
      else if (isPermanent(result)) rejected.push(key);
      else if (!(result?.status === 'failed' && result.reason === 'not-found')) continue;
      done.add(key.opId);
    }
    current = settle(current, {
      // One not answered stays, over the value it was sent against.
      fields: current.fields.filter((f) => !done.has(f.opId)).map((f) => after.sent.find((key) => key.opId === f.opId) ?? f),
    });
  }

  if (keepCards.length > 0) {
    const decisions = Object.fromEntries(keepCards.map((card) => [card.id, review.decisions[card.id]]));
    return { ...failedApply(current, { ...progress(), cards: [...keepCards, ...newCards], decisions }), rejected };
  }
  // A key held for a song this person gave up goes with it.
  const givenUp = new Set(songCards(review.cards).flatMap((card) => (review.decisions[card.id] === 'mine' ? [] : [card.itemId])));
  if (givenUp.size > 0) current = settle(current, { fields: current.fields.filter((f) => !(isKey(f) && givenUp.has(f.itemId))) });
  if (newCards.length > 0) {
    return outcome(
      'review',
      settle(current, {
        status: 'review',
        failedStage: undefined,
        base: latest,
        review: { ...progress(), synced: review.synced + synced, cards: newCards, decisions: {}, applied: [], restoring: undefined },
      }),
      { synced, rejected },
    );
  }
  // Changes typed while the review waited are still to send: they stay as offline changes.
  if (current.fields.length > 0 || current.moves.length > 0) {
    return outcome('synced', settle(current, { status: 'local', failedStage: undefined, base: latest, review: undefined }), {
      synced,
      rejected,
    });
  }
  return outcome('synced', null, { synced, rejected });
}
