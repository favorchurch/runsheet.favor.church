import { extractCellUrl } from '@/lib/richText';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY, type PlanActivity, type PlanColumn } from '@/lib/v3/plan/types';
import { sameContent } from '@/v3/bulk/history/sameContent';
import type { StepResult, TableHistory } from '@/v3/bulk/history/tableHistory';
import type { WorkspaceSong } from '@/v3/workspace/types';
import { fieldKey, type FieldSync, type FieldSyncSnapshot } from './fieldSync';
import { detailColumnKey, storedValue } from './overlay';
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
export function baseCellValue(activity: PlanActivity, key: string, source: CellSource): string {
  const base = storedValue(activity, key, detailColumnKey(source.columns));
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

export function sameFor(source: CellSource, key: string): (a: string, b: string) => boolean {
  return key !== TITLE_FIELD_KEY && source.columns.some((column) => column.key === key && column.kind === 'richText') ? sameRichValue : Object.is;
}

/** The field's name as the toast says it. */
export function fieldName(columns: CellSource['columns'], key: string): string {
  if (key === TITLE_FIELD_KEY) return 'Title';
  if (key === DURATION_FIELD_KEY) return 'Duration';
  if (key === SONG_FIELD_KEY) return 'Songs';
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
export type CellSync = Pick<FieldSync, 'edit' | 'getSnapshot' | 'subscribe'>;

/** A step's save Rock refused. */
export interface RefusedStep {
  way: 'undo' | 'redo';
  id: number;
  field: string;
  /** The value the field keeps. */
  kept: string;
  error?: string;
}

/**
 * Watches the save of a value a step wrote. Refused, the field goes back to what it held and the step back
 * to where it was: nothing reads as done, and the person can ask again.
 */
function watchStep(history: TableHistory, sync: CellSync, id: number, key: string, value: string, before: string, refused: (step: RefusedStep) => void): void {
  const step = history.pending();
  if (!step) return;
  const stop = sync.subscribe(() => {
    const entry = sync.getSnapshot().entries.get(fieldKey(id, key));
    if (entry && entry.value === value && (entry.state === 'pending' || entry.state === 'saving')) return;
    stop();
    if (entry?.state !== 'failed' || entry.value !== value) return;
    sync.edit(id, key, before, entry.loaded);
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
      now.sync.edit(activity.id, key, value, loadedCellValue(activity, key, now));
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
