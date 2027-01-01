import { htmlToPlainText } from '@/lib/richText';
import { stripTitleKey } from '@/v3/songs/key/model';
import type { PlanActivity, PlanColumn } from '@/lib/v3/plan/types';
import { SONG_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import type { TableHistory } from '@/v3/bulk/history/tableHistory';
import type { StepResult } from '@/v3/bulk/history/tableHistory';
import { cellValue, recordCellChange, sameFor, type CellSync, type RefusedStep } from '@/v3/sync/fieldCells';
import { fieldKey, type FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { detailColumnKey, storedValue } from '@/v3/sync/overlay';
import type { WorkspaceSong } from '../types';
import type { StoredResult } from './useCardsDraft';

export interface SongKeyPair {
  itemId: number;
  beforeSong: string;
  afterSong: string;
  beforeKey: string;
  afterKey: string;
}

export interface TitleKeyPair {
  itemId: number;
  beforeTitle: string;
  afterTitle: string;
  beforeKey: string;
  afterKey: string;
  songItemId: number | null;
}

function songNumberOrNull(value: string): number | null {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function songOf(row: PlanActivity | undefined): string {
  if (!row) return '';
  if (Object.hasOwn(row.fields, SONG_FIELD_KEY)) return row.fields[SONG_FIELD_KEY];
  return row.songItemId === null ? '' : String(row.songItemId);
}

function keyOf(row: PlanActivity | undefined): string {
  if (!row) return '';
  if (Object.hasOwn(row.fields, SONG_KEYS_FIELD_KEY)) return row.fields[SONG_KEYS_FIELD_KEY];
  return row.songKeys ?? '';
}

function writeAndWait(
  sync: CellSync,
  itemId: number,
  field: string,
  value: string,
  loaded: string,
  base: string | null | undefined,
  songItemId?: number | null,
): Promise<{ ok: true } | { ok: false; changed?: boolean; error?: string }> {
  const key = fieldKey(itemId, field);
  return new Promise((resolve) => {
    let done = false;
    let stop: () => void = () => undefined;
    const finish = (outcome: { ok: true } | { ok: false; changed?: boolean; error?: string }) => {
      if (done) return;
      done = true;
      stop();
      resolve(outcome);
    };
    const check = () => {
      const entry = sync.getSnapshot().entries.get(key);
      if (!entry) return finish({ ok: false, error: 'Save cancelled.' });
      if (entry.value !== value) return finish({ ok: false, error: 'Edited while saving.' });
      if (entry.state === 'pending' || entry.state === 'saving') return;
      if (entry.state === 'saved') return finish({ ok: true });
      if (entry.state === 'conflict') return finish({ ok: false, changed: true, error: entry.error });
      if (entry.state === 'local') return finish({ ok: false, error: 'You are offline.' });
      if (entry.state === 'failed' || entry.state === 'invalid') return finish({ ok: false, error: entry.error });
    };
    stop = sync.subscribe(check);
    sync.edit(itemId, field, value, loaded, base, songItemId);
    const immediate = sync.getSnapshot().entries.get(key);
    if (!immediate || (immediate.state === 'saved' && immediate.value === value)) {
      return finish({ ok: true });
    }
    if (immediate.state === 'pending') {
      sync.flush?.();
    } else {
      check();
    }
  });
}

/** Records one compound step for one or more rows whose song and key changed in a Save (final review H1). */
export function recordSongKeyStep(params: {
  history: TableHistory;
  pairs: readonly SongKeyPair[];
  read: () => {
    rows: readonly PlanActivity[];
    columns: readonly PlanColumn[];
    fieldSync: CellSync;
    inTableDraft: boolean;
    draftWriteBatch: (writes: ReadonlyArray<readonly [number, string, string]>) => boolean;
  };
  refused: (step: RefusedStep) => void;
}): void {
  const { history, pairs, read, refused } = params;
  if (pairs.length === 0) return;

  // Track completed song/key phases per direction so retrying a half-committed step finishes cleanly.
  const songDone: Record<'undo' | 'redo', Set<number>> = { undo: new Set(), redo: new Set() };
  const keyDone: Record<'undo' | 'redo', Set<number>> = { undo: new Set(), redo: new Set() };

  const run = async (way: 'undo' | 'redo'): Promise<StepResult> => {
    const now = read();
    const detailKey = detailColumnKey(now.columns);
    // Validate every row before writing anything so a stale row stops the batch cleanly.
    for (const pair of pairs) {
      const row = now.rows.find((one) => one.id === pair.itemId);
      if (!row) return 'gone';
      if (songDone[way].has(pair.itemId) || keyDone[way].has(pair.itemId)) continue;
      const expectedSong = way === 'undo' ? pair.afterSong : pair.beforeSong;
      const expectedKey = way === 'undo' ? pair.afterKey : pair.beforeKey;
      const currentSong = cellValue(row, SONG_FIELD_KEY, { snapshot: now.fieldSync.getSnapshot(), columns: now.columns });
      const currentKey = cellValue(row, SONG_KEYS_FIELD_KEY, { snapshot: now.fieldSync.getSnapshot(), columns: now.columns });
      if (currentSong !== expectedSong || currentKey !== expectedKey) {
        // Also allow matching the stored plan values or a failed retry of the same step.
        const snapshot = now.fieldSync.getSnapshot();
        const targetSong = way === 'undo' ? pair.beforeSong : pair.afterSong;
        const targetKey = way === 'undo' ? pair.beforeKey : pair.afterKey;
        const songEntry = snapshot.entries.get(fieldKey(pair.itemId, SONG_FIELD_KEY));
        const keyEntry = snapshot.entries.get(fieldKey(pair.itemId, SONG_KEYS_FIELD_KEY));
        const songOk =
          currentSong === expectedSong ||
          storedValue(row, SONG_FIELD_KEY, detailKey) === expectedSong ||
          (songEntry?.state === 'failed' && songEntry.value === targetSong);
        const keyOk =
          currentKey === expectedKey ||
          storedValue(row, SONG_KEYS_FIELD_KEY, detailKey) === expectedKey ||
          (keyEntry?.state === 'failed' && keyEntry.value === targetKey);
        if (!songOk || !keyOk) return 'changed';
      }
    }

    if (now.inTableDraft) {
      const batch: Array<readonly [number, string, string]> = [];
      for (const pair of pairs) {
        const targetSong = way === 'undo' ? pair.beforeSong : pair.afterSong;
        const targetKey = way === 'undo' ? pair.beforeKey : pair.afterKey;
        batch.push([pair.itemId, SONG_FIELD_KEY, targetSong], [pair.itemId, SONG_KEYS_FIELD_KEY, targetKey]);
      }
      if (!now.draftWriteBatch(batch)) return 'gone';
      songDone.undo.clear();
      songDone.redo.clear();
      keyDone.undo.clear();
      keyDone.redo.clear();
      return true;
    }

    for (const pair of pairs) {
      if (keyDone[way].has(pair.itemId)) continue;
      const row = read().rows.find((one) => one.id === pair.itemId);
      if (!row) return 'gone';
      const fromSong = way === 'undo' ? pair.afterSong : pair.beforeSong;
      const targetSong = way === 'undo' ? pair.beforeSong : pair.afterSong;
      const targetKey = way === 'undo' ? pair.beforeKey : pair.afterKey;
      const loadedSong = storedValue(row, SONG_FIELD_KEY, detailKey);

      if (!songDone[way].has(pair.itemId)) {
        // Song FIRST, wait for Rock's answer. If the song write is refused, leave the key alone.
        const songResult = await writeAndWait(now.fieldSync, pair.itemId, SONG_FIELD_KEY, targetSong, loadedSong, fromSong);
        if (!songResult.ok) {
          refused({
            way,
            id: pair.itemId,
            field: SONG_FIELD_KEY,
            kept: fromSong,
            changed: songResult.changed,
            error: songResult.error,
          });
          return songResult.changed ? 'changed' : 'later';
        }
        songDone[way].add(pair.itemId);
      }

      // Now write the key with '' as its base (the song write cleared Rock's key) and its songItemId.
      const keyResult = await writeAndWait(
        now.fieldSync,
        pair.itemId,
        SONG_KEYS_FIELD_KEY,
        targetKey,
        '',
        '',
        songNumberOrNull(targetSong),
      );
      if (!keyResult.ok) {
        refused({
          way,
          id: pair.itemId,
          field: SONG_KEYS_FIELD_KEY,
          kept: '',
          changed: keyResult.changed,
          error: keyResult.error,
        });
        return keyResult.changed ? 'changed' : 'later';
      }
      keyDone[way].add(pair.itemId);
    }
    songDone.undo.clear();
    songDone.redo.clear();
    keyDone.undo.clear();
    keyDone.redo.clear();
    return true;
  };

  history.record({
    about: { id: pairs[0].itemId, field: pairs.length === 1 ? 'Songs' : 'Songs and keys' },
    undo: () => run('undo'),
    redo: () => run('redo'),
  });
}

/** Records one compound step for a title-key move (title and SONGKEYS in the same Save). */
function recordTitleKeyStep(params: {
  history: TableHistory;
  pair: TitleKeyPair;
  read: () => {
    rows: readonly PlanActivity[];
    columns: readonly PlanColumn[];
    fieldSync: CellSync;
    inTableDraft: boolean;
    draftWriteBatch: (writes: ReadonlyArray<readonly [number, string, string]>) => boolean;
  };
  refused: (step: RefusedStep) => void;
}): void {
  const { history, pair, read, refused } = params;
  const firstDone: Record<'undo' | 'redo', boolean> = { undo: false, redo: false };
  const run = async (way: 'undo' | 'redo'): Promise<StepResult> => {
    const now = read();
    const row = now.rows.find((one) => one.id === pair.itemId);
    if (!row) return 'gone';
    const detailKey = detailColumnKey(now.columns);
    const fromTitle = way === 'undo' ? pair.afterTitle : pair.beforeTitle;
    const toTitle = way === 'undo' ? pair.beforeTitle : pair.afterTitle;
    const fromKey = way === 'undo' ? pair.afterKey : pair.beforeKey;
    const toKey = way === 'undo' ? pair.beforeKey : pair.afterKey;
    const snapshot = now.fieldSync.getSnapshot();
    const currentTitle = cellValue(row, TITLE_FIELD_KEY, { snapshot, columns: now.columns });
    const currentKey = cellValue(row, SONG_KEYS_FIELD_KEY, { snapshot, columns: now.columns });
    const titleEntry = snapshot.entries.get(fieldKey(pair.itemId, TITLE_FIELD_KEY));
    const keyEntry = snapshot.entries.get(fieldKey(pair.itemId, SONG_KEYS_FIELD_KEY));
    const titleMatches =
      sameFor(now, TITLE_FIELD_KEY)(currentTitle, fromTitle) ||
      sameFor(now, TITLE_FIELD_KEY)(storedValue(row, TITLE_FIELD_KEY, detailKey), fromTitle) ||
      (titleEntry?.state === 'failed' && sameFor(now, TITLE_FIELD_KEY)(titleEntry.value, toTitle));
    const keyMatches =
      currentKey === fromKey ||
      storedValue(row, SONG_KEYS_FIELD_KEY, detailKey) === fromKey ||
      (keyEntry?.state === 'failed' && keyEntry.value === toKey);
    if (way === 'undo') {
      if (!firstDone.undo && !titleMatches) return 'changed';
      if (!keyMatches) return 'changed';
    } else {
      if (!firstDone.redo && !keyMatches) return 'changed';
      if (!titleMatches) return 'changed';
    }

    if (now.inTableDraft) {
      if (
        !now.draftWriteBatch([
          [pair.itemId, TITLE_FIELD_KEY, toTitle],
          [pair.itemId, SONG_KEYS_FIELD_KEY, toKey],
        ])
      ) {
        return 'gone';
      }
      firstDone.undo = false;
      firstDone.redo = false;
      return true;
    }

    if (way === 'undo') {
      // Undo: restore title with the typed key note first, then clear SONGKEYS.
      if (!firstDone.undo) {
        const titleResult = await writeAndWait(now.fieldSync, pair.itemId, TITLE_FIELD_KEY, toTitle, fromTitle, fromTitle);
        if (!titleResult.ok) {
          refused({ way, id: pair.itemId, field: TITLE_FIELD_KEY, kept: fromTitle, changed: titleResult.changed, error: titleResult.error });
          return titleResult.changed ? 'changed' : 'later';
        }
        firstDone.undo = true;
      }
      const keyResult = await writeAndWait(now.fieldSync, pair.itemId, SONG_KEYS_FIELD_KEY, toKey, fromKey, fromKey, pair.songItemId);
      if (!keyResult.ok) {
        refused({ way, id: pair.itemId, field: SONG_KEYS_FIELD_KEY, kept: fromKey, changed: keyResult.changed, error: keyResult.error });
        return keyResult.changed ? 'changed' : 'later';
      }
      firstDone.undo = false;
      firstDone.redo = false;
      return true;
    }

    // Redo (F4): store SONGKEYS first, and strip the title only after the key is stored.
    if (!firstDone.redo) {
      const keyResult = await writeAndWait(now.fieldSync, pair.itemId, SONG_KEYS_FIELD_KEY, toKey, fromKey, fromKey, pair.songItemId);
      if (!keyResult.ok) {
        refused({ way, id: pair.itemId, field: SONG_KEYS_FIELD_KEY, kept: fromKey, changed: keyResult.changed, error: keyResult.error });
        return keyResult.changed ? 'changed' : 'later';
      }
      firstDone.redo = true;
    }
    const titleResult = await writeAndWait(now.fieldSync, pair.itemId, TITLE_FIELD_KEY, toTitle, fromTitle, fromTitle);
    if (!titleResult.ok) {
      refused({ way, id: pair.itemId, field: TITLE_FIELD_KEY, kept: fromTitle, changed: titleResult.changed, error: titleResult.error });
      return titleResult.changed ? 'changed' : 'later';
    }
    firstDone.undo = false;
    firstDone.redo = false;
    return true;
  };

  history.record({
    about: { id: pair.itemId, field: 'Song key' },
    undo: () => run('undo'),
    redo: () => run('redo'),
  });
}

/** A saved song replacement and its title cleanup remain one undo step. */
function recordSongTitleStep(params: {
  history: TableHistory;
  itemId: number;
  beforeSong: string;
  afterSong: string;
  beforeTitle: string;
  afterTitle: string;
  read: () => { rows: readonly PlanActivity[]; columns: readonly PlanColumn[]; fieldSync: CellSync; inTableDraft: boolean; draftWriteBatch: (writes: ReadonlyArray<readonly [number, string, string]>) => boolean };
  refused: (step: RefusedStep) => void;
}): void {
  const { history, itemId, read, refused } = params;
  const firstDone = { undo: false, redo: false };
  const run = async (way: 'undo' | 'redo'): Promise<StepResult> => {
    const now = read();
    const row = now.rows.find((one) => one.id === itemId);
    if (!row) return 'gone';
    const fromSong = way === 'undo' ? params.afterSong : params.beforeSong;
    const toSong = way === 'undo' ? params.beforeSong : params.afterSong;
    const fromTitle = way === 'undo' ? params.afterTitle : params.beforeTitle;
    const toTitle = way === 'undo' ? params.beforeTitle : params.afterTitle;
    const snapshot = now.fieldSync.getSnapshot();
    const source = { snapshot, columns: now.columns };
    const detail = detailColumnKey(now.columns);
    const song = cellValue(row, SONG_FIELD_KEY, source);
    const title = cellValue(row, TITLE_FIELD_KEY, source);
    const songEntry = snapshot.entries.get(fieldKey(itemId, SONG_FIELD_KEY));
    const titleEntry = snapshot.entries.get(fieldKey(itemId, TITLE_FIELD_KEY));
    const songMatches = song === fromSong || storedValue(row, SONG_FIELD_KEY, detail) === fromSong || (songEntry?.state === 'failed' && songEntry.value === toSong);
    const titleMatches = sameFor(now, TITLE_FIELD_KEY)(title, fromTitle) || sameFor(now, TITLE_FIELD_KEY)(storedValue(row, TITLE_FIELD_KEY, detail), fromTitle) || (titleEntry?.state === 'failed' && sameFor(now, TITLE_FIELD_KEY)(titleEntry.value, toTitle));
    if ((firstDone[way] ? song !== toSong : !songMatches) || !titleMatches) return 'changed';
    if (now.inTableDraft) {
      if (!now.draftWriteBatch([[itemId, SONG_FIELD_KEY, toSong], [itemId, TITLE_FIELD_KEY, toTitle]])) return 'gone';
    } else {
      if (!firstDone[way]) {
        const result = await writeAndWait(now.fieldSync, itemId, SONG_FIELD_KEY, toSong, fromSong, fromSong);
        if (!result.ok) {
          refused({ way, id: itemId, field: SONG_FIELD_KEY, kept: fromSong, changed: result.changed, error: result.error });
          return result.changed ? 'changed' : 'later';
        }
        firstDone[way] = true;
      }
      const result = await writeAndWait(now.fieldSync, itemId, TITLE_FIELD_KEY, toTitle, fromTitle, fromTitle);
      if (!result.ok) {
        refused({ way, id: itemId, field: TITLE_FIELD_KEY, kept: fromTitle, changed: result.changed, error: result.error });
        return result.changed ? 'changed' : 'later';
      }
    }
    firstDone.undo = false;
    firstDone.redo = false;
    return true;
  };
  history.record({ about: { id: itemId, field: 'Song' }, undo: () => run('undo'), redo: () => run('redo') });
}

/**
 * Records field changes from a saved draft onto `history`, keeping:
 * - paired song+key changes (across one or many rows in one Save) as one Undo step (song first, then key with base '')
 * - title+key moves (title + SONGKEYS without a song change) as one Undo step
 * - all other single-field changes as regular cell steps.
 */
export function recordSavedFieldChanges(params: {
  history: TableHistory;
  result: StoredResult;
  held: readonly PlanActivity[];
  merged: readonly PlanActivity[];
  inSection: ReadonlySet<string>;
  snapshot: FieldSyncSnapshot;
  columns: readonly PlanColumn[];
  songs?: Readonly<Record<number, readonly WorkspaceSong[]>>;
  read: () => {
    rows: readonly PlanActivity[];
    columns: readonly PlanColumn[];
    fieldSync: CellSync;
    inTableDraft: boolean;
    draftWriteBatch: (writes: ReadonlyArray<readonly [number, string, string]>) => boolean;
  };
  refused: (step: RefusedStep) => void;
}): void {
  const { history, result, held, merged, inSection, snapshot, columns, songs, read, refused } = params;
  const byItem = new Map<number, Array<Extract<StoredResult['changes'][number], { kind: 'field' }>>>();
  for (const change of result.changes) {
    if (change.kind !== 'field' || inSection.has(fieldKey(change.itemId, change.field))) continue;
    const list = byItem.get(change.itemId);
    if (list) list.push(change);
    else byItem.set(change.itemId, [change]);
  }

  const songKeyPairs: SongKeyPair[] = [];
  const handled = new Set<string>();
  const source = { snapshot, columns, songs };

  for (const [itemId, changes] of byItem) {
    const beforeRow = held.find((one) => one.id === itemId);
    const afterRow = merged.find((one) => one.id === itemId);
    if (!beforeRow) continue;
    const songChange = changes.find((c) => c.field === SONG_FIELD_KEY);
    const keyChange = changes.find((c) => c.field === SONG_KEYS_FIELD_KEY);
    const titleChange = changes.find((c) => c.field === TITLE_FIELD_KEY);
    const beforeSong = cellValue(beforeRow, SONG_FIELD_KEY, source);
    const afterSong = songChange ? songChange.after : songOf(afterRow);
    const beforeKey = cellValue(beforeRow, SONG_KEYS_FIELD_KEY, source);
    const afterKey = keyChange ? keyChange.after : keyOf(afterRow);

    const stripped = titleChange && stripTitleKey(titleChange.before, htmlToPlainText(titleChange.before).replace(/\s+/g, ' ').trim());
    const movedTitleKey = stripped != null && sameFor({ columns }, TITLE_FIELD_KEY)(stripped, titleChange!.after);
    if (songChange && titleChange && movedTitleKey && !keyChange && beforeKey === afterKey) {
      recordSongTitleStep({ history, itemId, beforeSong, afterSong, beforeTitle: cellValue(beforeRow, TITLE_FIELD_KEY, source), afterTitle: titleChange.after, read, refused });
      handled.add(fieldKey(itemId, SONG_FIELD_KEY));
      handled.add(fieldKey(itemId, TITLE_FIELD_KEY));
    } else if (songChange && (keyChange || beforeKey !== afterKey)) {
      songKeyPairs.push({ itemId, beforeSong, afterSong, beforeKey, afterKey });
      handled.add(fieldKey(itemId, SONG_FIELD_KEY));
      handled.add(fieldKey(itemId, SONG_KEYS_FIELD_KEY));
    } else if (!songChange && titleChange && keyChange) {
      recordTitleKeyStep({
        history,
        pair: {
          itemId,
          beforeTitle: cellValue(beforeRow, TITLE_FIELD_KEY, source),
          afterTitle: titleChange.after,
          beforeKey,
          afterKey,
          songItemId: songNumberOrNull(afterSong),
        },
        read,
        refused,
      });
      handled.add(fieldKey(itemId, TITLE_FIELD_KEY));
      handled.add(fieldKey(itemId, SONG_KEYS_FIELD_KEY));
    }
  }

  // Record every remaining single-field change as before.
  for (const change of result.changes) {
    if (change.kind !== 'field' || inSection.has(fieldKey(change.itemId, change.field))) continue;
    if (handled.has(fieldKey(change.itemId, change.field))) continue;
    const row = held.find((one) => one.id === change.itemId);
    if (!row) continue;
    recordCellChange(history, row, change.field, change.after, { snapshot, columns, songs });
    history.seal();
  }

  // All song+key pairs from this Save share ONE Undo step so Undo brings them back together, each song before its key.
  if (songKeyPairs.length > 0) {
    recordSongKeyStep({ history, pairs: songKeyPairs, read, refused });
  }
}
