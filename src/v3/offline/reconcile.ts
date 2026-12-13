import {
  DURATION_FIELD_KEY,
  SONG_FIELD_KEY,
  TITLE_FIELD_KEY,
  type ActivityActionResult,
  type ActivitySnapshot,
  type ApplyOfflineBatchResult,
  type MoveDirection,
  type OfflineOp,
  type OfflineOpResult,
  type ServicePlan,
} from '@/lib/v3/plan/types';
import { validateLocalField } from '@/v3/sync/values';
import { activityTitle, fieldLabel, orderAfterMoves } from './draft';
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
} from './types';

/**
 * Reconnect reconciliation (SPEC "Offline and reconciliation", M25 to M28). Offline changes go to
 * applyOfflineBatch in one request, each with the value it was made against, so the server writes
 * only what nobody else touched. What comes back as a conflict becomes a card for the person to
 * decide; nothing is overwritten until they choose. Nothing here touches React or storage.
 */

export interface OfflineTransport {
  applyBatch(ops: OfflineOp[]): Promise<ApplyOfflineBatchResult>;
  restore(snapshot: ActivitySnapshot): Promise<ActivityActionResult>;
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
  /** Fields that fail a client check (an empty title): never sent, handed back to live editing. */
  leftovers: DraftField[];
}

type Result = OfflineOpResult['result'];

const isInvalid = (f: DraftField) => validateLocalField(f.field, f.value) !== null;

/** The batch was refused before any op ran: edit access changed, or the runsheet is gone or hidden. */
function refusedAtGate(res: ApplyOfflineBatchResult, opCount: number): boolean {
  return (
    !res.success &&
    Boolean(res.error) &&
    res.results.length === opCount &&
    res.results.every((r) => r.result.status === 'failed' && (r.result.reason === 'unauthorized' || r.result.reason === 'not-found'))
  );
}

function orderOf(plan: Pick<CachedServicePlan, 'activities'>): number[] {
  return plan.activities.map((a) => a.id);
}

/** Up to four titles around an activity: two before, itself, one after. */
function around(order: readonly number[], itemId: number, title: (id: number) => string): string[] {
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

function deletedCard(itemId: number, fields: DraftField[], base: CachedServicePlan): DeletedConflictCard {
  const activity = base.activities.find((a) => a.id === itemId);
  return {
    id: `d-${fields[0].opId}`,
    kind: 'deleted',
    itemId,
    title: activityTitle(activity),
    changes: fields.map((f) => ({
      field: f.field,
      label: fieldLabel(base, f.field),
      value: f.value,
    })),
    durationMinutes: activity?.durationMinutes ?? 0,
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

function emptyReview(): OfflineReview {
  return {
    synced: 0,
    others: 0,
    othersBy: [],
    cards: [],
    decisions: {},
    applied: [],
  };
}

function settle(draft: OfflineDraft, patch: Partial<OfflineDraft>): OfflineDraft {
  return { ...draft, ...patch, updatedAt: new Date().toISOString() };
}

/**
 * Sends everything made offline in one batch. Clean changes sync at once; conflicts become cards
 * (review); a refusal at the gate sends nothing (access); a network or Rock failure keeps every
 * change on the device (failed).
 */
export async function syncDraft(
  draft: OfflineDraft,
  transport: OfflineTransport,
  prepare: PrepareValue = (_f, v) => v,
): Promise<SyncOutcome> {
  const invalid = draft.fields.filter(isInvalid);
  const sendable = draft.fields.filter((f) => !isInvalid(f));
  const review = draft.review ?? emptyReview();
  const ops: OfflineOp[] = [
    ...sendable.map(
      (f): OfflineOp => ({
        opId: f.opId,
        kind: 'saveField',
        itemId: f.itemId,
        field: f.field,
        baseValue: f.base,
        value: prepare(f.field, f.value),
      }),
    ),
    ...draft.moves.map(
      (m): OfflineOp => ({
        opId: m.opId,
        kind: 'move',
        itemId: m.itemId,
        direction: m.direction,
        baseAfterItemId: m.baseAfterItemId,
      }),
    ),
  ];

  if (ops.length === 0) {
    if (review.cards.length > 0)
      return {
        kind: 'review',
        draft: settle(draft, { status: 'review', failedStage: undefined }),
        synced: 0,
        leftovers: [],
      };
    return { kind: 'synced', draft: null, synced: 0, leftovers: invalid };
  }

  let res: ApplyOfflineBatchResult;
  try {
    res = await transport.applyBatch(ops);
  } catch {
    return {
      kind: 'failed',
      draft: settle(draft, { status: 'failed', failedStage: 'sync' }),
      synced: 0,
      leftovers: [],
    };
  }
  if (refusedAtGate(res, ops.length))
    return {
      kind: 'access',
      draft: settle(draft, { status: 'access', failedStage: undefined }),
      synced: 0,
      leftovers: [],
    };
  if (res.results.length === 0)
    return {
      kind: 'failed',
      draft: settle(draft, { status: 'failed', failedStage: 'sync' }),
      synced: 0,
      leftovers: [],
    };

  const fresh = await transport.loadPlan().catch(() => null);
  const byOp = new Map(res.results.map((r) => [r.opId, r.result]));
  const cards: ConflictCard[] = [];
  const keepFields: DraftField[] = [];
  const keepMoves: DraftMove[] = [];
  const deleted = new Map<number, DraftField[]>();
  let synced = 0;

  for (const field of sendable) {
    const result = byOp.get(field.opId);
    if (result?.status === 'saved') synced += 1;
    else if (result?.status === 'conflict') cards.push(fieldCard(field, result, draft.base));
    else if (result?.status === 'failed' && result.reason === 'not-found')
      deleted.set(field.itemId, [...(deleted.get(field.itemId) ?? []), field]);
    else keepFields.push(field);
  }

  const myOrder = orderAfterMoves(orderOf(draft.base), draft.moves);
  const movedConflicts = new Map<number, string>();
  const movedSaved = new Set<number>();
  for (const move of draft.moves) {
    const result = byOp.get(move.opId);
    if (result?.status === 'saved') movedSaved.add(move.itemId);
    else if (result?.status === 'failed' && result.reason === 'conflict') {
      if (!movedConflicts.has(move.itemId)) movedConflicts.set(move.itemId, move.opId);
    } else if (result?.status === 'failed' && result.reason === 'not-found') {
      // Moved here, deleted by someone else: a move alone leaves nothing to keep.
    } else keepMoves.push(move);
  }
  synced += [...movedSaved].filter((id) => !movedConflicts.has(id)).length;
  for (const [itemId, opId] of movedConflicts) cards.push(movedCard(itemId, opId, myOrder, fresh, draft.base));
  for (const [itemId, fields] of deleted) cards.push(deletedCard(itemId, fields, draft.base));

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
  if (keepFields.length > 0 || keepMoves.length > 0) {
    return {
      kind: 'failed',
      draft: settle(draft, {
        status: 'failed',
        failedStage: 'sync',
        fields: [...keepFields, ...invalid],
        moves: keepMoves,
        review: nextReview,
      }),
      synced,
      leftovers: [],
    };
  }
  if (nextReview.cards.length > 0) {
    return {
      kind: 'review',
      draft: settle(draft, {
        status: 'review',
        failedStage: undefined,
        fields: [],
        moves: [],
        review: nextReview,
      }),
      synced,
      leftovers: invalid,
    };
  }
  return { kind: 'synced', draft: null, synced, leftovers: invalid };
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
  const steps: Array<{
    direction: MoveDirection;
    baseAfterItemId: number | null;
  }> = [];
  while (index !== target) {
    const direction: MoveDirection = index > target ? 'up' : 'down';
    steps.push({
      direction,
      baseAfterItemId: index > 0 ? current[index - 1] : null,
    });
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
  base: CachedServicePlan,
  fresh: Pick<CachedServicePlan, 'activities'>,
): ActivitySnapshot {
  const order = orderOf(base);
  const index = order.indexOf(card.itemId);
  const activity = base.activities[index];
  const attributeValues: Record<string, string> = {};
  let title = activity?.fields[TITLE_FIELD_KEY] ?? activity?.title ?? card.title;
  let durationMinutes = activity?.durationMinutes ?? card.durationMinutes;
  let songItemId = activity?.songItemId ?? null;
  for (const [key, value] of Object.entries(activity?.fields ?? {})) {
    if (key !== TITLE_FIELD_KEY && key !== DURATION_FIELD_KEY && key !== SONG_FIELD_KEY) attributeValues[key] = value;
  }
  for (const change of card.changes) {
    if (change.field === TITLE_FIELD_KEY) title = change.value;
    else if (change.field === DURATION_FIELD_KEY) durationMinutes = Number(change.value) || 0;
    else if (change.field === SONG_FIELD_KEY) songItemId = Number(change.value) || null;
    else attributeValues[change.field] = change.value;
  }
  const freshIds = new Set(orderOf(fresh));
  let afterItemId: number | null = null;
  for (let i = index - 1; i >= 0; i -= 1) {
    if (freshIds.has(order[i])) {
      afterItemId = order[i];
      break;
    }
  }
  return {
    title,
    durationMinutes,
    songItemId,
    attributeValues,
    afterItemId,
    position: Math.max(0, index),
  };
}

function failedApply(draft: OfflineDraft, review: OfflineReview): SyncOutcome {
  return {
    kind: 'failed',
    draft: settle(draft, { status: 'failed', failedStage: 'apply', review }),
    synced: 0,
    leftovers: [],
  };
}

/**
 * Applies the person's decisions: their side of a field is written over the other person's,
 * a deleted activity comes back with their change, a moved one goes where they put it. "Theirs"
 * needs nothing sent. Any failure keeps every choice and change on the device.
 * `onProgress` persists a step that reached Rock (a restore) before the next one runs.
 */
export async function applyDecisions(
  draft: OfflineDraft,
  transport: OfflineTransport,
  prepare: PrepareValue = (_f, v) => v,
  onProgress?: (draft: OfflineDraft) => Promise<void> | void,
): Promise<SyncOutcome> {
  const review = draft.review ?? emptyReview();
  if (review.cards.some((card) => !review.decisions[card.id])) {
    return {
      kind: draft.status === 'failed' ? 'failed' : 'review',
      draft,
      synced: 0,
      leftovers: [],
    };
  }

  const fresh = await transport.loadPlan().catch(() => null);
  if (!fresh) return failedApply(draft, review);

  const mineCards = review.cards.filter((card) => review.decisions[card.id] === 'mine');
  const applied = new Set(review.applied);
  /** Activities brought back here, old id to new id, so a move can still sit after them. */
  const restored = new Map<number, number>();
  let current: OfflineDraft = draft;
  let synced = 0;

  for (const card of mineCards) {
    if (card.kind !== 'deleted' || applied.has(card.id)) continue;
    let result: ActivityActionResult;
    try {
      result = await transport.restore(restoreSnapshot(card, draft.base, fresh));
    } catch {
      return failedApply(current, { ...review, applied: [...applied] });
    }
    if (result.status === 'failed') {
      if (result.reason === 'unauthorized')
        return {
          kind: 'access',
          draft: settle(current, { status: 'access' }),
          synced,
          leftovers: [],
        };
      return failedApply(current, { ...review, applied: [...applied] });
    }
    applied.add(card.id);
    restored.set(card.itemId, result.itemId);
    synced += 1;
    current = settle(current, { review: { ...review, applied: [...applied] } });
    await onProgress?.(current);
  }

  // A restore changed the order: read it again so moves are worked out against what Rock holds.
  const latest = restored.size > 0 ? ((await transport.loadPlan().catch(() => null)) ?? fresh) : fresh;
  const freshOrder = orderOf(latest);
  const freshIds = new Set(freshOrder);
  const ops: OfflineOp[] = [];
  const opCard = new Map<string, ConflictCard>();
  for (const card of mineCards) {
    if (card.kind === 'field') {
      if (!freshIds.has(card.itemId)) continue;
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
    } else if (card.kind === 'moved') {
      // After the nearest activity above it in this person's order that Rock still has.
      const anchor = card.afterIds.map((id) => restored.get(id) ?? id).find((id) => freshIds.has(id)) ?? null;
      movesToPlace(freshOrder, card.itemId, anchor).forEach((step, i) => {
        const opId = `${card.id}-${i}`.slice(0, 64);
        ops.push({ opId, kind: 'move', itemId: card.itemId, ...step });
        opCard.set(opId, card);
      });
    }
  }

  const keepCards: ConflictCard[] = [];
  const newCards: ConflictCard[] = [];
  if (ops.length > 0) {
    let res: ApplyOfflineBatchResult;
    try {
      res = await transport.applyBatch(ops);
    } catch {
      return failedApply(current, { ...review, applied: [...applied] });
    }
    if (refusedAtGate(res, ops.length))
      return {
        kind: 'access',
        draft: settle(current, { status: 'access' }),
        synced,
        leftovers: [],
      };
    const byOp = new Map(res.results.map((r) => [r.opId, r.result]));
    const done = new Set<string>();
    const failedCards = new Set<string>();
    for (const op of ops) {
      const card = opCard.get(op.opId)!;
      const result = byOp.get(op.opId);
      if (result?.status === 'saved') continue;
      if (result?.status === 'conflict' && card.kind === 'field') {
        newCards.push({
          ...card,
          id: `${card.id}r`.slice(0, 60),
          theirs: result.theirs,
          by: result.by
            ? {
                name: result.by.displayName,
                at: result.by.changedAt || undefined,
              }
            : undefined,
        });
        done.add(card.id);
      } else if (result?.status === 'failed' && result.reason === 'conflict' && card.kind === 'moved') {
        // Someone moved it again meanwhile: ask again. Later steps of the same card are skipped as conflicts too.
        if (!done.has(card.id)) newCards.push({ ...card, id: `${card.id}r`.slice(0, 60) });
        done.add(card.id);
      } else if (result?.status === 'failed' && result.reason === 'not-found') {
        done.add(card.id);
      } else {
        failedCards.add(card.id);
      }
    }
    for (const card of mineCards) if (failedCards.has(card.id) && !done.has(card.id)) keepCards.push(card);
    synced += mineCards.filter((card) => card.kind !== 'deleted' && !done.has(card.id) && !failedCards.has(card.id)).length;
  }

  if (keepCards.length > 0) {
    const decisions = Object.fromEntries(keepCards.map((card) => [card.id, review.decisions[card.id]]));
    return failedApply(current, {
      ...review,
      cards: [...keepCards, ...newCards],
      decisions,
      applied: [...applied],
    });
  }
  if (newCards.length > 0) {
    return {
      kind: 'review',
      draft: settle(current, {
        status: 'review',
        failedStage: undefined,
        review: {
          ...review,
          synced: review.synced + synced,
          cards: newCards,
          decisions: {},
          applied: [],
        },
      }),
      synced,
      leftovers: [],
    };
  }
  return {
    kind: 'synced',
    draft: null,
    synced,
    leftovers: current.fields.filter(isInvalid),
  };
}
