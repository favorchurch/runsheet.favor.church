import { htmlToPlainText } from '@/lib/richText';
import { formatDuration } from '@/lib/v3/plan/duration';
import { walkRows } from '@/lib/v3/plan/sections';
import { MAX_FIELD_VALUE_LENGTH } from '@/lib/v3/plan/fields';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type MoveDirection, type PlanActivity } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { fieldKey } from '@/v3/sync/fieldSync';
import { validateLocalField } from '@/v3/sync/values';
import { detailColumnKey } from '@/v3/sync/overlay';
import { moveLocal, retime } from '@/v3/workspace/model';
import { toCachedServicePlan } from './store';
import type { CachedServicePlan, DraftField, OfflineDraft, OfflineIdentity } from './types';

/**
 * Offline changes to one runsheet (SPEC "Offline and reconciliation"): text and durations per
 * field, each with the value the server held when it was typed, and Move up / Move down with the
 * activity that was above. Pure functions: the caller persists the draft after every change.
 */

/** What the server would refuse for the whole batch: a value longer than saveField accepts. */
export const VALUE_TOO_LONG = 'This value is too long.';

/**
 * Client checks on an offline field. A field that fails one reads "Not saved" with this error and
 * is held back from the batch, so the rest of the person's changes still sync.
 */
export function offlineFieldError(field: string, value: string): string | null {
  return validateLocalField(field, value) ?? (value.length > MAX_FIELD_VALUE_LENGTH ? VALUE_TOO_LONG : null);
}

/**
 * Held back from a sync: fails a client check, or carries a base the server's schema refuses (and with
 * it the whole batch). Such a field is never sent; it goes back to the person to fix.
 */
export function isHeldBack(field: Pick<DraftField, 'field' | 'value' | 'base'>): boolean {
  return offlineFieldError(field.field, field.value) !== null || (field.base?.length ?? 0) > MAX_FIELD_VALUE_LENGTH;
}

/**
 * Held-back fields the person has not touched since the sync started: those go back to them as they
 * were. One edited or typed back meanwhile is already carried by mergeLateChanges, and handing the old
 * value back on top would undo that edit.
 */
export function untouchedLeftovers<T extends Pick<DraftField, 'key' | 'value'>>(
  leftovers: readonly T[],
  sent: OfflineDraft,
  current: OfflineDraft | null,
): T[] {
  if (!current || current === sent) return [...leftovers];
  return leftovers.filter((field) => current.fields.find((f) => f.key === field.key)?.value === field.value);
}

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
 * After a send that failed, Rock may hold what was sent (the answer, not the write, can be what was
 * lost). Undoing a change then has to be sent too: it can no longer be folded away as never made.
 */
function mayHaveReachedRock(draft: OfflineDraft): boolean {
  return draft.status === 'failed';
}

/**
 * Records a field typed offline. `loaded` is the value the person started from (the plan's).
 * Typing a field back to where it started removes it: nothing is left to send. After a failed send it
 * stays, with the start value, so Rock is set back to it.
 */
export function recordField(draft: OfflineDraft, edit: { itemId: number; field: string; value: string; loaded: string }): OfflineDraft {
  const key = fieldKey(edit.itemId, edit.field);
  const existing = draft.fields.find((f) => f.key === key);
  const base = existing ? existing.base : edit.loaded;
  // A key belongs to the song it was set for: a song change takes the row's earlier key edit with it.
  const newSong = edit.field === SONG_FIELD_KEY && edit.value !== (existing ? existing.value : edit.loaded);
  const fields = newSong ? draft.fields.filter((f) => f.key !== fieldKey(edit.itemId, SONG_KEYS_FIELD_KEY)) : draft.fields;
  // Beside a song change the loaded key is still to send: storing the song clears it.
  const withSong = edit.field === SONG_KEYS_FIELD_KEY && fields.some((f) => f.key === fieldKey(edit.itemId, SONG_FIELD_KEY));
  if (edit.value === (base ?? '') && !withSong && !(existing && mayHaveReachedRock(draft))) {
    return existing || fields !== draft.fields ? touched(draft, { fields: fields.filter((f) => f.key !== key) }) : draft;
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
    fields: existing ? fields.map((f) => (f.key === key ? next : f)) : [...fields, next],
  });
}

/**
 * Records Move up or Move down on the order as shown. A move that undoes the one just before it
 * (same activity, other way) removes both, unless a failed send may have applied the first: then the
 * undo is kept as a move of its own. A move past either end changes nothing.
 */
export function recordMove(draft: OfflineDraft, itemId: number, direction: MoveDirection, order: readonly number[]): OfflineDraft {
  const index = order.indexOf(itemId);
  if (index < 0 || (direction === 'up' && index === 0) || (direction === 'down' && index === order.length - 1)) return draft;
  const last = draft.moves[draft.moves.length - 1];
  if (last && last.itemId === itemId && last.direction !== direction && !mayHaveReachedRock(draft)) {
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
  // A row moved into or out of a section with a set time changes where the runsheet ends (#255).
  return { ...draft.base, activities, plannedEndMinutes: walkRows(activities, draft.base.serviceStartMinutes).plannedEndMinutes };
}

/** Changes still on this device: typed fields, moves and decisions waiting. */
export function pendingCount(draft: OfflineDraft | null): number {
  if (!draft) return 0;
  return draft.fields.length + new Set(draft.moves.map((m) => m.itemId)).size + (draft.review?.cards.length ?? 0);
}

export function isDraftEmpty(draft: OfflineDraft): boolean {
  return draft.fields.length === 0 && draft.moves.length === 0 && !draft.review?.cards.length;
}

/**
 * Changes made while a sync was on its way are kept on top of what the sync left, never lost to it:
 * fields typed since (sent with the value the sync sent as their base), fields typed back to where
 * they started (sent back to that value), moves made since, and moves undone since (sent in reverse).
 * Anything left over makes the draft local again so it goes out on the next sync.
 */
export function mergeLateChanges(
  outcome: OfflineDraft | null,
  sent: OfflineDraft,
  current: OfflineDraft | null,
  identity: OfflineIdentity,
): OfflineDraft | null {
  if (!current || current === sent) return outcome;
  const currentKeys = new Set(current.fields.map((f) => f.key));
  // A field held back from the sync never reached Rock: its late edit keeps the base it was typed on.
  const sentFields = sent.fields.filter((field) => !isHeldBack(field));
  const late = current.fields.filter((field) => sent.fields.find((s) => s.key === field.key)?.value !== field.value);
  // A key that left with its song's change was not typed back.
  const songValue = (fields: OfflineDraft['fields'], itemId: number) => fields.find((f) => f.key === fieldKey(itemId, SONG_FIELD_KEY))?.value;
  const reverted = sentFields.filter(
    (field) => !currentKeys.has(field.key) && !(field.field === SONG_KEYS_FIELD_KEY && songValue(current.fields, field.itemId) !== songValue(sent.fields, field.itemId)),
  );
  const sentMoves = new Set(sent.moves.map((m) => m.opId));
  const currentMoves = new Set(current.moves.map((m) => m.opId));
  const lateMoves = current.moves.filter((m) => !sentMoves.has(m.opId));
  const undone = sent.moves.filter((m) => !currentMoves.has(m.opId));
  if (late.length === 0 && reverted.length === 0 && lateMoves.length === 0 && undone.length === 0) return outcome;

  let next = outcome ?? createDraft(identity, sent.channelId, sent.base);
  for (const field of late) {
    const sentField = sentFields.find((s) => s.key === field.key);
    next = recordField(next, {
      itemId: field.itemId,
      field: field.field,
      value: field.value,
      loaded: sentField ? sentField.value : (field.base ?? ''),
    });
  }
  for (const field of reverted) {
    // The sync sent the typed value; the person had gone back to the start, so that goes out next.
    next = recordField(next, { itemId: field.itemId, field: field.field, value: field.base ?? '', loaded: field.value });
  }
  // Each reverse move is sent against the order the reverse moves before it leave.
  let after = orderAfterMoves(
    sent.base.activities.map((a) => a.id),
    sent.moves,
  );
  const reverse = [...undone].reverse().map((move) => {
    const index = after.indexOf(move.itemId);
    const direction = move.direction === 'up' ? ('down' as const) : ('up' as const);
    const step = { opId: newOpId(), itemId: move.itemId, direction, baseAfterItemId: index > 0 ? after[index - 1] : null };
    after = orderAfterMoves(after, [step]);
    return step;
  });
  next = { ...next, moves: [...next.moves, ...reverse, ...lateMoves] };
  return next.status === 'failed' || next.status === 'access' ? next : { ...next, status: 'local' };
}

/** A draft loaded from the device, with changes typed before it finished loading laid on top. */
export function mergeStoredDraft(stored: OfflineDraft, typed: OfflineDraft | null): OfflineDraft {
  if (!typed || typed === stored) return stored;
  let next = stored;
  for (const field of typed.fields)
    next = recordField(next, { itemId: field.itemId, field: field.field, value: field.value, loaded: field.base ?? '' });
  return { ...next, moves: [...next.moves, ...typed.moves] };
}

/** "Lighting", "Detail", "Title": the name a person knows a field by. */
export function fieldLabel(plan: Pick<CachedServicePlan, 'columns'>, field: string): string {
  if (field === TITLE_FIELD_KEY) return 'Title';
  if (field === DURATION_FIELD_KEY) return 'Duration';
  if (field === SONG_FIELD_KEY) return 'Song';
  if (field === SONG_KEYS_FIELD_KEY) return 'Song key';
  if (field === detailColumnKey(plan.columns)) return 'Detail';
  return plan.columns.find((c) => c.key === field)?.name ?? field;
}

/** A stored value as one line of text: "46 min" or "3:17" for a duration, plain text for rich text. */
export function displayValue(field: string, value: string): string {
  if (field === DURATION_FIELD_KEY) {
    const minutes = Number(value);
    return Number.isFinite(minutes) ? formatDuration(minutes) : value;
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
