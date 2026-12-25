import { canonicalFieldKey } from './fields';
import { SECTION_FIELD_KEY } from './sections';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY } from './types';

export interface ClassicSaveLockCell {
  itemId: number;
  field: string;
}

type SaveRow = { id: number | string; isNew?: boolean; changedKeys?: string[]; attributeValues?: Record<string, string> };

/** Row and time changes are not field-locked in V3, so they take no cell lock here either. */
const UNLOCKED_KEYS = new Set(['order', 'startDateTime']);

/**
 * The cells a classic table save is about to write, as V3 names them for its per-field lock (#253).
 * Only rows that already exist take locks. A row without changedKeys writes every column, so it
 * takes a lock on each one. Cells come back sorted so that two saves always lock in the same order.
 */
export function classicSaveLockCells(rows: readonly SaveRow[], columnKeys: readonly string[] = []): ClassicSaveLockCell[] {
  const cells = new Map<string, ClassicSaveLockCell>();
  for (const row of rows) {
    if (typeof row.id !== 'number' || row.isNew || !Number.isSafeInteger(row.id) || row.id <= 0) continue;
    // SECTION is no column: a whole-row save writes it only when the row carries a value.
    const section = row.attributeValues?.[SECTION_FIELD_KEY] ? [SECTION_FIELD_KEY] : [];
    const keys = row.changedKeys ?? [TITLE_FIELD_KEY, DURATION_FIELD_KEY, SONG_FIELD_KEY, ...section, ...columnKeys];
    for (const key of keys) {
      if (UNLOCKED_KEYS.has(key)) continue;
      const field = canonicalFieldKey(key);
      cells.set(`${row.id}:${field}`, { itemId: row.id, field });
    }
  }
  return [...cells.values()].sort((a, b) => a.itemId - b.itemId || (a.field < b.field ? -1 : a.field > b.field ? 1 : 0));
}
