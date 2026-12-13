import { htmlToPlainText } from '@/lib/richText';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type MoveDirection, type PlanActivity } from '@/lib/v3/plan/types';
import { fieldKey } from '@/v3/sync/fieldSync';
import { detailColumnKey } from '@/v3/sync/overlay';
import { moveLocal, retime } from '@/v3/workspace/model';
import { toCachedServicePlan } from './store';
import type { CachedServicePlan, DraftField, OfflineDraft, OfflineIdentity } from './types';

/**
 * Offline changes to one runsheet (SPEC "Offline and reconciliation"): text and durations per
 * field, each with the value the server held when it was typed, and Move up / Move down with the
 * activity that was above. Pure functions: the caller persists the draft after every change.
 */

let counter = 0;

/** A unique op id, short enough for the offline batch (64 characters). */
export function newOpId(): string {
  counter += 1;
  return `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}${counter.toString(36)}`;
}

export function createDraft(identity: OfflineIdentity, channelId: number, base: CachedServicePlan, now = new Date()): OfflineDraft {
  return {
    version: 1,
    personId: identity.personId,
    campus: identity.campus,
    channelId,
    base: toCachedServicePlan(base),
    fields: [],
    moves: [],
    status: 'local',
    updatedAt: now.toISOString(),
  };
}

function touched(draft: OfflineDraft, patch: Partial<OfflineDraft>): OfflineDraft {
  return { ...draft, ...patch, updatedAt: new Date().toISOString() };
}

/**
 * Records a field typed offline. `loaded` is the value the person started from (the plan's).
 * Typing a field back to where it started removes it: nothing is left to send.
 */
export function recordField(draft: OfflineDraft, edit: { itemId: number; field: string; value: string; loaded: string }): OfflineDraft {
  const key = fieldKey(edit.itemId, edit.field);
  const existing = draft.fields.find((f) => f.key === key);
  const base = existing ? existing.base : edit.loaded;
  if (edit.value === (base ?? '')) {
    return existing ? touched(draft, { fields: draft.fields.filter((f) => f.key !== key) }) : draft;
  }
  const next: DraftField = existing
    ? { ...existing, value: edit.value }
    : {
        opId: newOpId(),
        key,
        itemId: edit.itemId,
        field: edit.field,
        base,
        value: edit.value,
      };
  return touched(draft, {
    fields: existing ? draft.fields.map((f) => (f.key === key ? next : f)) : [...draft.fields, next],
  });
}

/**
 * Records Move up or Move down on the order as shown. A move that undoes the one just before it
 * (same activity, other way) removes both. A move past either end changes nothing.
 */
export function recordMove(draft: OfflineDraft, itemId: number, direction: MoveDirection, order: readonly number[]): OfflineDraft {
  const index = order.indexOf(itemId);
  if (index < 0 || (direction === 'up' && index === 0) || (direction === 'down' && index === order.length - 1)) return draft;
  const last = draft.moves[draft.moves.length - 1];
  if (last && last.itemId === itemId && last.direction !== direction) {
    return touched(draft, { moves: draft.moves.slice(0, -1) });
  }
  const baseAfterItemId = index > 0 ? order[index - 1] : null;
  return touched(draft, {
    moves: [...draft.moves, { opId: newOpId(), itemId, direction, baseAfterItemId }],
  });
}

/** Activity ids in order after the offline moves. */
export function orderAfterMoves(order: readonly number[], moves: OfflineDraft['moves']): number[] {
  let ids = order.map((id) => ({ id }));
  for (const move of moves) ids = moveLocal(ids, move.itemId, move.direction);
  return ids.map((row) => row.id);
}

/** The plan as this device shows it: the base plan with the offline moves applied and retimed. */
export function draftPlan(draft: OfflineDraft): CachedServicePlan {
  if (draft.moves.length === 0) return draft.base;
  const byId = new Map(draft.base.activities.map((a) => [a.id, a]));
  const order = orderAfterMoves(
    draft.base.activities.map((a) => a.id),
    draft.moves,
  );
  const activities = retime(
    order.map((id) => byId.get(id)!),
    draft.base.serviceStartMinutes,
  );
  return { ...draft.base, activities };
}

/** Changes still on this device: typed fields, moves and decisions waiting. */
export function pendingCount(draft: OfflineDraft | null): number {
  if (!draft) return 0;
  return draft.fields.length + new Set(draft.moves.map((m) => m.itemId)).size + (draft.review?.cards.length ?? 0);
}

export function isDraftEmpty(draft: OfflineDraft): boolean {
  return draft.fields.length === 0 && draft.moves.length === 0 && !draft.review?.cards.length;
}

/** "Lighting", "Detail", "Title": the name a person knows a field by. */
export function fieldLabel(plan: Pick<CachedServicePlan, 'columns'>, field: string): string {
  if (field === TITLE_FIELD_KEY) return 'Title';
  if (field === DURATION_FIELD_KEY) return 'Duration';
  if (field === SONG_FIELD_KEY) return 'Song';
  if (field === detailColumnKey(plan.columns)) return 'Detail';
  return plan.columns.find((c) => c.key === field)?.name ?? field;
}

/** A stored value as one line of text: "46 min" for a duration, plain text for rich text. */
export function displayValue(field: string, value: string): string {
  if (field === DURATION_FIELD_KEY) {
    const minutes = Number(value);
    return Number.isFinite(minutes) ? `${minutes} min` : value;
  }
  const text = htmlToPlainText(value).replace(/\s+/g, ' ').trim();
  return text || 'Empty';
}

export function activityTitle(activity: Pick<PlanActivity, 'titleText'> | undefined): string {
  return activity?.titleText.trim() || 'Untitled activity';
}

/**
 * The offline changes as plain text, for "Copy my changes": one line per change, readable by a
 * planner who will enter them by hand.
 */
export function describeDraft(draft: OfflineDraft, serviceTitle: string): string {
  const byId = new Map(draft.base.activities.map((a) => [a.id, a]));
  const lines: string[] = [];
  const name = (id: number) => activityTitle(byId.get(id));
  const fieldLine = (itemId: number, field: string, value: string) =>
    `- ${name(itemId)} · ${fieldLabel(draft.base, field)}: ${displayValue(field, value)}`;

  for (const card of draft.review?.cards ?? []) {
    if (card.kind === 'field') lines.push(fieldLine(card.itemId, card.field, card.mine));
    else if (card.kind === 'deleted') for (const change of card.changes) lines.push(fieldLine(card.itemId, change.field, change.value));
    else lines.push(`- ${card.title}: moved. Order: ${card.mineOrder.join(', ')}`);
  }
  for (const field of draft.fields) lines.push(fieldLine(field.itemId, field.field, field.value));
  const moved = [...new Set(draft.moves.map((m) => m.itemId))];
  if (moved.length > 0) {
    const order = orderAfterMoves(
      draft.base.activities.map((a) => a.id),
      draft.moves,
    );
    for (const id of moved) {
      const index = order.indexOf(id);
      const after = index > 0 ? `after ${name(order[index - 1])}` : 'first';
      lines.push(`- ${name(id)}: moved, now ${after}`);
    }
  }
  const count = lines.length;
  return [`Offline changes to ${serviceTitle} (${count} not synced):`, ...lines].join('\n');
}
