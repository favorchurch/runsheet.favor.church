import type { FieldSyncSnapshot } from './fieldSync';

/**
 * Edits that had not been confirmed when the page went away, kept in this browser so the next visit
 * can offer them back ("Restore unsaved changes"). One entry per person and service. Offline edits
 * are not kept here: the device draft already holds those.
 */
export interface UnsavedEdit {
  itemId: number;
  /** Canonical Rock attribute key. */
  field: string;
  /** What the person had typed. */
  value: string;
  /** The value the service held when it was typed: Restore sends against this, so a change made since still asks. */
  base: string | null;
}

export type UnsavedStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const PREFIX = 'runsheet-unsaved:';
const WAITING = new Set(['pending', 'saving', 'failed', 'invalid', 'conflict']);
/** A guard against a stored value that is not ours. */
const MAX_EDITS = 200;

/** This browser's site storage, or null where it is blocked (reading it throws there). */
export function siteStorage(read: () => UnsavedStorage = () => window.localStorage): UnsavedStorage | null {
  try {
    return read();
  } catch {
    return null;
  }
}

export function unsavedKey(personId: number, channelId: number): string {
  return `${PREFIX}${personId}:${channelId}`;
}

/** The fields the server has not confirmed: still waiting, failed, held back or in conflict. */
export function unsavedFrom(snapshot: FieldSyncSnapshot): UnsavedEdit[] {
  const edits: UnsavedEdit[] = [];
  for (const entry of snapshot.entries.values()) {
    if (WAITING.has(entry.state)) edits.push({ itemId: entry.itemId, field: entry.field, value: entry.value, base: entry.base });
  }
  return edits;
}

export function saveUnsaved(storage: UnsavedStorage | null, key: string, edits: readonly UnsavedEdit[]): void {
  try {
    if (!storage) return;
    if (edits.length === 0) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(edits.slice(0, MAX_EDITS)));
  } catch {
    // Storage full or blocked: the edit is still sent as usual, only the restore is lost.
  }
}

export function loadUnsaved(storage: UnsavedStorage | null, key: string): UnsavedEdit[] {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (edit) =>
          typeof edit === 'object' &&
          edit !== null &&
          Number.isSafeInteger(edit.itemId) &&
          typeof edit.field === 'string' &&
          typeof edit.value === 'string' &&
          (edit.base === null || typeof edit.base === 'string'),
      )
      .slice(0, MAX_EDITS) as UnsavedEdit[];
  } catch {
    return [];
  }
}

export function clearUnsaved(storage: UnsavedStorage | null, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}
