/**
 * What the grid needs of Save and Cancel (runsheet 542). With it, the grid sends nothing: every change joins
 * the one draft, and the bar under the table saves or cancels it. Without it the grid is as before.
 */
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { DraftCellMark, DraftRowMark } from '@/v3/draft/model';
import type { DraftBarState } from '@/v3/draft/ui/words';
import type { WorkspaceSong } from '@/v3/workspace/types';

export interface TableDraft {
  /** Every row the Table shows, deleted rows in their places, values and times following the draft. */
  rows: PlanActivity[];
  /** When the runsheet ends with the draft on it. */
  plannedEndMinutes: number;
  /** Saving, or a kept draft waiting for Continue or Discard: nothing can be typed or changed. */
  locked: boolean;
  rowMarks: ReadonlyMap<number, DraftRowMark>;
  /** Marks of changed cells of stored rows, by `fieldKey`. */
  cellMarks: ReadonlyMap<string, DraftCellMark>;
  /** What someone else saved for a cell under review: their name, and their value as it reads. */
  theirs: (itemId: number, field: string) => { name: string; value: string } | null;
  set: (itemId: number, field: string, value: string) => void;
  /** Several cells of one activity as one step for Undo. */
  setMany: (itemId: number, writes: ReadonlyArray<readonly [string, string]>) => void;
  /** Ends the step being typed into. */
  seal: () => void;
  /** Takes note of the draft as a cell opens. The answer drops what was typed since (Escape). */
  mark: () => () => void;
  /** The id a row has now: a new row of an earlier Save goes on under its real id. */
  resolve: (itemId: number) => number;
  /** A new activity directly after another (null: first). Its draft id, or null when none was added. */
  add: (after: number | null) => number | null;
  remove: (itemId: number) => void;
  restore: (itemId: number) => void;
  /** Puts an activity directly after another (null: first). */
  move: (itemId: number, after: number | null) => void;
  songs: Readonly<Record<number, readonly WorkspaceSong[]>>;
  onSongPicked: (song: WorkspaceSong) => void;
  /** The cell Save stopped at, to be opened with its words. `press` changes with each Save. */
  invalid: { id: number; field: string; message: string; press: number } | null;
  bar: {
    state: DraftBarState | null;
    onCancel: () => void;
    onSave: () => void;
    onReview: () => void;
    /** "Saved" has had its time. */
    onLeft: () => void;
    savedMs?: number;
  };
}
