import { extractCellUrl } from '@/lib/richText';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type PlanActivity, type PlanColumn } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { sameContent } from '@/v3/bulk/history/sameContent';
import type { StepResult, TableHistory } from '@/v3/bulk/history/tableHistory';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { fieldKey, type FieldSync, type FieldSyncSnapshot } from './fieldSync';
import { detailColumnKey, isLocalValueCurrent, storedValue } from './overlay';
import { validateLocalField } from './values';

/**
 * One activity field as a cell, for the grid, the activity editor and the steps of Undo: what it holds,
 * what a change is sent against, and how a step writes it back. It needs no grid on screen.
 */

/** What a cell is read from: the field engine's snapshot, the plan's columns and the songs it shows. */
export interface CellSource {
  snapshot: FieldSyncSnapshot;
  columns: readonly Pick<PlanColumn, 'key' | 'name' | 'kind'>[];
  songs?: Readonly<Record<number, readonly Pick<WorkspaceSong, 'id'>[]>>;
}

/** The plan's value of a cell. A plan that names the song only in its song list still holds that song. */
function baseCellValue(activity: PlanActivity, key: string, source: CellSource): string {
  const detailKey = detailColumnKey(source.columns);
  const base = storedValue(activity, key, detailKey);
  if (key === SONG_KEYS_FIELD_KEY) {
    // A song change cleared the key on Rock, so a key set right after it starts from ''.
    const songEntry = source.snapshot.entries.get(fieldKey(activity.id, SONG_FIELD_KEY));
    if (songEntry && isLocalValueCurrent(songEntry, activity, detailKey)) {
      const loadedSong = baseCellValue(activity, SONG_FIELD_KEY, source);
      if (songEntry.value !== loadedSong) return '';
    }
    return base;
  }
  const song = key === SONG_FIELD_KEY && !base ? source.songs?.[activity.id]?.[0] : undefined;
  return song ? String(song.id) : base;
}

/** The value the person sees: their local one while it applies, else the plan's. */
export function cellValue(activity: PlanActivity, key: string, source: CellSource): string {
  const entry = source.snapshot.entries.get(fieldKey(activity.id, key));
  const base = baseCellValue(activity, key, source);
  return entry && (entry.state !== 'saved' || base === entry.loaded) ? entry.value : base;
}

/** What a change is made from: the field's own entry says it while there is one. */
export function loadedCellValue(activity: PlanActivity, key: string, source: CellSource): string {
  return source.snapshot.entries.get(fieldKey(activity.id, key))?.loaded ?? baseCellValue(activity, key, source);
}

/** The last value of a cell that passed the client checks: what a step leaves there or puts back. */
function validCellValue(activity: PlanActivity, key: string, source: CellSource): string {
  const entry = source.snapshot.entries.get(fieldKey(activity.id, key));
  return entry?.state === 'invalid' ? (entry.lastValid ?? baseCellValue(activity, key, source)) : cellValue(activity, key, source);
}

/** Two stored values of a rich text cell are the same one when the editor reads them alike, link included. */
function sameRichValue(a: string, b: string): boolean {
  const pa = extractCellUrl(a);
  const pb = extractCellUrl(b);
  return pa.url === pb.url && sameContent(pa.contentHtml, pb.contentHtml);
}

export function sameFor(source: Pick<CellSource, 'columns'>, key: string): (a: string, b: string) => boolean {
  return key !== TITLE_FIELD_KEY && source.columns.some((column) => column.key === key && column.kind === 'richText') ? sameRichValue : Object.is;
}

/** Whether every field the person sees on `activity` reads as it does in one of `versions` of it. */
export function readsAsOneOf(activity: PlanActivity, versions: readonly PlanActivity[], source: CellSource): boolean {
  const hasSongKeys =
    Object.hasOwn(activity.fields, SONG_KEYS_FIELD_KEY) ||
    Boolean(activity.songKeys) ||
    versions.some((version) => Object.hasOwn(version.fields, SONG_KEYS_FIELD_KEY) || Boolean(version.songKeys));
  const keys = [
    TITLE_FIELD_KEY,
    DURATION_FIELD_KEY,
    SONG_FIELD_KEY,
    ...(hasSongKeys ? [SONG_KEYS_FIELD_KEY] : []),
    ...source.columns.map((column) => column.key),
  ];
  return keys.every((key) => {
    const now = cellValue(activity, key, source);
    return versions.some((version) => sameFor(source, key)(now, baseCellValue(version, key, source)));
  });
}

/** The field's name as the toast says it. */
export function fieldName(columns: CellSource['columns'], key: string): string {
  if (key === TITLE_FIELD_KEY) return 'Title';
  if (key === DURATION_FIELD_KEY) return 'Duration';
  if (key === SONG_FIELD_KEY) return 'Songs';
  if (key === SONG_KEYS_FIELD_KEY) return 'Song key';
  if (key === detailColumnKey(columns)) return 'Detail';
  return columns.find((column) => column.key === key)?.name ?? key;
}

/**
 * Records one change of one cell, before it is sent. A value that fails a client check is no step, and nor is
 * one that reads the same (an editor tidying what it opened). Changes to one cell in one visit to it are one step.
 */
export function recordCellChange(history: TableHistory, activity: PlanActivity, key: string, value: string, source: CellSource): void {
  if (validateLocalField(key, value) !== null) return;
  history.change(
    activity.id + ':' + key,
    validCellValue(activity, key, source),
    value,
    (next, expected) => history.writeCell(activity.id, key, next, expected),
    sameFor(source, key),
    { id: activity.id, field: fieldName(source.columns, key) },
  );
}

/** The field save engine a step writes through. */
export type CellSync = Pick<FieldSync, 'edit' | 'getSnapshot' | 'subscribe' | 'resend' | 'settle'> & Partial<Pick<FieldSync, 'flush'>>;

/** A step's save Rock did not take. */
export interface RefusedStep {
  way: 'undo' | 'redo';
  id: number;
  field: string;
  /** The value the field keeps. */
  kept: string;
  /** Someone else had changed the field: the step is dropped, not kept to be tried again. */
  changed?: boolean;
  error?: string;
}

/**
 * Watches the save of a value a step wrote. Refused, the field goes back to what it held and the step back
 * to where it was: nothing reads as done, and the person can ask again. Answered with someone else's value,
 * the step leaves the history.
 */
function watchStep(history: TableHistory, sync: CellSync, id: number, key: string, value: string, before: string, refused: (step: RefusedStep) => void): void {
  const step = history.pending();
  if (!step) return;
  const field = fieldKey(id, key);
  let sent = false;
  const stop = sync.subscribe(() => {
    const entry = sync.getSnapshot().entries.get(field);
    if (entry?.value === value) {
      if (entry.state === 'saving') sent = true;
      if (entry.state === 'pending' || entry.state === 'saving') return;
      // The failure of a save that was in flight when the step was applied: the step's own value is still to go.
      if (entry.state === 'failed' && !sent && sync.resend) return sync.resend(field, value, before);
    }
    stop();
    if (entry?.value !== value) return;
    if (entry.state === 'conflict') {
      step.drop();
      refused({ way: step.way, id, field: key, kept: value, changed: true });
      return;
    }
    if (entry.state !== 'failed') return;
    // With no answer the step's value may have landed: the old one is sent too, so Rock ends with what shows.
    if (entry.unreachable && sync.resend) sync.resend(field, before, value);
    else sync.edit(id, key, before, entry.loaded);
    step.putBack();
    refused({ way: step.way, id, field: key, kept: before, error: entry.error });
  });
}

/** How a step writes a cell and checks it, against the rows and the engine as they are when it is applied. */
export function cellWriter(
  history: TableHistory,
  read: () => CellSource & { rows: readonly PlanActivity[]; sync: CellSync },
  refused: (step: RefusedStep) => void,
) {
  const find = (id: number) => {
    const now = read();
    return { now, activity: now.rows.find((row) => row.id === id) };
  };
  return {
    write(id: number, key: string, value: string): boolean {
      const { now, activity } = find(id);
      if (!activity) return false;
      // Against the value the plan loaded with: a step applied while the one before it is still being saved
      // must not take the value it just changed as the plan's.
      const before = validCellValue(activity, key, now);
      const field = fieldKey(activity.id, key);
      const unanswered = now.sync.getSnapshot().entries.get(field);
      // A save that got no answer may have landed: going back to the confirmed value has to be sent, not
      // taken as already saved.
      // Only for a save that has stopped: one still waiting or out is sent by the edit below.
      const stopped = unanswered?.unreachable && (unanswered.state === 'failed' || unanswered.state === 'local');
      const songItemId =
        key === SONG_KEYS_FIELD_KEY ? (Number(cellValue(activity, SONG_FIELD_KEY, now)) || null) : undefined;
      if (stopped && unanswered.base === value && unanswered.value !== value && now.sync.resend) {
        now.sync.resend(field, value, unanswered.value);
      } else {
        now.sync.edit(activity.id, key, value, loadedCellValue(activity, key, now), undefined, songItemId);
      }
      watchStep(history, now.sync, activity.id, key, value, before, refused);
      return true;
    },
    holds(id: number, key: string, expected: string): StepResult {
      const { now, activity } = find(id);
      if (!activity) return 'gone';
      // Someone else's value is waiting for a decision: it was changed since.
      if (now.snapshot.entries.get(fieldKey(activity.id, key))?.state === 'conflict') return 'changed';
      return sameFor(now, key)(validCellValue(activity, key, now), expected) || 'changed';
    },
  };
}
