/**
 * What the version before Save and Cancel kept on the device (runsheet 542): the offline changes, and the texts
 * a save had not confirmed. They join the draft once, so the same dialog offers them, and their old copies are
 * removed after the draft holds them. Nothing here sends.
 */
import { htmlToPlainText } from '@/lib/richText';
import { canonicalFieldKey } from '@/lib/v3/plan/fields';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import { orderAfterMoves } from '@/v3/offline/draft';
import { getOfflineStore, type OfflineStore } from '@/v3/offline/store';
import type { CachedServicePlan, OfflineDraft, OfflineIdentity } from '@/v3/offline/types';
import { fieldKey } from '@/v3/sync/fieldSync';
import { detailColumnKey, storedValue } from '@/v3/sync/overlay';
import { clearUnsaved, loadUnsaved, siteStorage, unsavedKey, type UnsavedEdit, type UnsavedStorage } from '@/v3/sync/unsavedStore';
import type { DraftPlace, RunsheetDraft } from './model';

export interface LegacyChanges {
  /** When the offline changes were last changed. Null without them: the unconfirmed texts have no time. */
  updatedAt: string | null;
  /**
   * `draft` with them in it. What the draft already holds is left as it is. `texts`: the cells that came from
   * the unconfirmed texts.
   */
  merge(plan: CachedServicePlan, draft: RunsheetDraft): { draft: RunsheetDraft; texts: string[] };
  /** Removes the old copies. */
  clear(): Promise<void>;
}

export type ReadLegacy = (identity: OfflineIdentity, channelId: number) => Promise<LegacyChanges | null>;

/** `order` with `id` directly under the first of `above` it holds, or at the top. */
function under(order: readonly number[], id: number, above: readonly number[]): number[] {
  const rest = order.filter((one) => one !== id);
  const anchor = above.find((one) => rest.includes(one));
  const at = anchor === undefined ? 0 : rest.indexOf(anchor) + 1;
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

function mergeLegacy(plan: CachedServicePlan, draft: RunsheetDraft, old: OfflineDraft | null, texts: readonly UnsavedEdit[]): ReturnType<LegacyChanges['merge']> {
  const rows = new Map(plan.activities.map((row) => [row.id, row]));
  const cells = { ...draft.edits.cells };
  const seen = { ...draft.seen };
  let placed: DraftPlace[] = [...draft.edits.placed];
  let baseOrder = draft.edits.baseOrder;

  const add = (itemId: number, key: string, base: string | null, value: string) => {
    const field = canonicalFieldKey(key);
    const at = fieldKey(itemId, field);
    if (itemId > 0 && !cells[at] && !isRestrictedPreacherNoteField(field)) cells[at] = { itemId, field, base, value };
  };
  /** Rows of the older copy that the draft now changes, for those the plan no longer has. */
  const changed = new Set<number>();

  for (const change of old?.fields ?? []) {
    add(change.itemId, change.field, change.base, change.value);
    changed.add(change.itemId);
  }

  if (old && old.moves.length > 0) {
    const before = old.base.activities.map((row) => row.id);
    const after = orderAfterMoves(before, old.moves);
    if (!placed.some((place) => place.id > 0)) baseOrder = before;
    // Top first, so each row's anchor is in place before the rows under it.
    const moved = [...new Set(old.moves.map((move) => move.itemId))].filter((id) => after.includes(id)).sort((a, b) => after.indexOf(a) - after.indexOf(b));
    for (const id of moved) {
      const at = after.indexOf(id);
      changed.add(id);
      if (!placed.some((place) => place.id === id)) placed = [...placed, { id, after: at > 0 ? after[at - 1] : null }];
    }
  }

  // What waited for a decision waits for it again, in Review. A card already answered with theirs is done.
  const review = old?.review;
  for (const card of review?.cards ?? []) {
    if (review!.decisions[card.id] === 'theirs' || review!.applied.includes(card.id)) continue;
    if (card.kind === 'field') {
      // A base that is not their value, so that Review asks before theirs is written over.
      add(card.itemId, card.field, card.theirs === '' ? card.mine : null, card.mine);
      changed.add(card.itemId);
    } else if (card.kind === 'moved') {
      if (placed.some((place) => place.id === card.itemId)) continue;
      // Over the order so far: a second card keeps what the first one needs asked.
      baseOrder = under(baseOrder, card.itemId, card.afterIds);
      placed = [...placed, { id: card.itemId, after: card.afterIds.find((id) => rows.has(id)) ?? null }];
    } else {
      const { restore } = card;
      // Sent to be brought back, and a row of that name is new in the plan: it arrived. Its changes may not have.
      const known = new Set(old!.base.activities.map((row) => row.id));
      const name = htmlToPlainText(restore.title).trim();
      const arrived = review!.restoring?.includes(card.id) ? plan.activities.find((row) => !known.has(row.id) && row.titleText.trim() === name) : undefined;
      if (arrived) {
        for (const change of card.changes) add(arrived.id, change.field, null, change.value);
        continue;
      }
      seen[card.itemId] = {
        ...restore.attributeValues,
        [TITLE_FIELD_KEY]: restore.title,
        [DURATION_FIELD_KEY]: String(restore.durationMinutes),
        ...(restore.songItemId === null ? {} : { [SONG_FIELD_KEY]: String(restore.songItemId) }),
      };
      if (!baseOrder.includes(card.itemId)) baseOrder = under(baseOrder, card.itemId, restore.afterIds);
      for (const change of card.changes) add(card.itemId, change.field, null, change.value);
    }
  }

  const detailKey = detailColumnKey(plan.columns);
  const before = new Set(Object.keys(cells));
  for (const text of texts) {
    const row = rows.get(text.itemId);
    // As before the switch: nothing is offered for a row that is gone, or a text the service already holds.
    if (!row) continue;
    const current = storedValue(row, text.field, detailKey);
    if (current !== text.value) add(text.itemId, text.field, text.base ?? current, text.value);
  }

  const fromTexts = Object.keys(cells).filter((key) => !before.has(key));

  // A changed row that someone deleted since: what it held, so that Review can bring all of it back.
  const rowsThen = old?.base.activities ?? [];
  const oldDetail = old ? detailColumnKey(old.base.columns) : undefined;
  rowsThen.forEach((row, index) => {
    if (rows.has(row.id) || !changed.has(row.id)) return;
    const keys = [TITLE_FIELD_KEY, DURATION_FIELD_KEY, SONG_FIELD_KEY, ...old!.base.columns.map((column) => column.key)];
    seen[row.id] = Object.fromEntries(keys.filter((key) => !isRestrictedPreacherNoteField(key)).map((key) => [key, storedValue(row, key, oldDetail)]));
    if (!baseOrder.includes(row.id)) {
      baseOrder = under(
        baseOrder,
        row.id,
        rowsThen
          .slice(0, index)
          .map((one) => one.id)
          .reverse(),
      );
    }
  });

  return { draft: { ...draft, edits: { ...draft.edits, cells, placed, baseOrder }, seen }, texts: fromTexts };
}

/** Reads this person's old copies of one runsheet. */
export function legacyChanges(store: () => Promise<OfflineStore> = getOfflineStore, storage: () => UnsavedStorage | null = () => siteStorage()): ReadLegacy {
  return async (identity, channelId) => {
    const offline = await store()
      .then((copy) => copy.loadDraft(identity, channelId))
      .catch(() => null);
    const key = unsavedKey(identity.personId, channelId);
    const texts = loadUnsaved(storage(), key);
    if (!offline && texts.length === 0) return null;
    return {
      updatedAt: offline?.updatedAt ?? null,
      merge: (plan, draft) => mergeLegacy(plan, draft, offline, texts),
      async clear() {
        if (offline) await (await store()).deleteDraft(identity, channelId);
        clearUnsaved(storage(), key);
      },
    };
  };
}
