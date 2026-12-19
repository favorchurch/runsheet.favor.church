import type { MoveDirection } from '@/lib/v3/plan/types';
import type { FieldEntry, FieldSync, FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { isDraftEmpty, offlineFieldError, recordField, recordMove } from './draft';
import type { OfflineDraft } from './types';

/**
 * The editor's save engine while changes stay on this device. It has the same shape as the live
 * engine (src/v3/sync/fieldSync), so the activity editor and the bulk grid work unchanged, but
 * nothing is sent: every field reads "On this device only" and each change lands in the offline
 * draft, which the owner persists. Values that fail a client check read "Not saved" as they do online.
 */
export interface DraftSync extends FieldSync {
  getDraft(): OfflineDraft | null;
  /** Replaces the draft (loaded from the device, or what is left after a sync). Does not call onChange. */
  setDraft(draft: OfflineDraft | null): void;
  /** Records Move up or Move down on the order as shown. */
  move(itemId: number, direction: MoveDirection, order: readonly number[]): void;
}

export interface DraftSyncOptions {
  /** A new, empty draft for the first change. */
  start: () => OfflineDraft;
  onChange: (draft: OfflineDraft) => void;
  /** True while a sync is on its way: an emptied draft is kept then, so the sync sees what was undone. */
  keepEmpty?: () => boolean;
}

function toSnapshot(draft: OfflineDraft | null): FieldSyncSnapshot {
  const entries = new Map<string, FieldEntry>();
  for (const field of draft?.fields ?? []) {
    const error = offlineFieldError(field.field, field.value);
    entries.set(field.key, {
      key: field.key,
      itemId: field.itemId,
      field: field.field,
      value: field.value,
      base: field.base,
      loaded: field.base ?? '',
      state: error ? 'invalid' : 'local',
      error: error ?? undefined,
      // While it fails a check the plan keeps the value the field had (a duration's times do not jump).
      lastValid: error ? (field.base ?? '') : undefined,
    });
  }
  return { entries, lastSavedAt: null, online: false };
}

export function createDraftSync(options: DraftSyncOptions, initial: OfflineDraft | null = null): DraftSync {
  let draft = initial;
  let snapshot = toSnapshot(draft);
  const listeners = new Set<() => void>();

  const replace = (next: OfflineDraft | null) => {
    draft = next;
    snapshot = toSnapshot(draft);
    for (const listener of listeners) listener();
  };
  const change = (next: OfflineDraft) => {
    if (next === draft) return;
    // Emptied by the person: the next change starts a new draft on the plan as it is by then.
    replace(next.status === 'local' && isDraftEmpty(next) && !options.keepEmpty?.() ? null : next);
    options.onChange(next);
  };
  const noop = () => undefined;

  return {
    edit(itemId, field, value, loaded) {
      change(recordField(draft ?? options.start(), { itemId, field, value, loaded }));
    },
    move(itemId, direction, order) {
      change(recordMove(draft ?? options.start(), itemId, direction, order));
    },
    getDraft: () => draft,
    setDraft: replace,
    // Nothing is sent from here: retrying, deciding and flushing wait for the connection.
    retry: noop,
    keepMine: noop,
    useTheirs: noop,
    flush: noop,
    setOnline: noop,
    // Offline changes outlive the rows on screen: an activity is only gone once Rock says so.
    retain: noop,
    // Nothing here is confirmed yet, so a reload never settles an offline change away.
    settle: noop,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose() {
      listeners.clear();
    },
    // Nothing to re-arm: listeners come back through subscribe.
    resume: noop,
  };
}
