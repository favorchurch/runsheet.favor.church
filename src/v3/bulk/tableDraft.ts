/**
 * What the grid needs of Save and Cancel (runsheet 542). The grid sends nothing: every change joins the one
 * draft, and the bar under the table saves or cancels it. A grid without it is read-only.
 */
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { SectionChange } from '@/lib/v3/sections/change/types';
import type { DraftCellMark, DraftRowMark } from '@/v3/draft/model';
import type { DraftBarState } from '@/v3/draft/ui/words';
import type { OtherServiceKeyResult, OtherServiceKeyTarget } from '@/v3/songs/key';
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
  /** Cells of any activities as one step for Undo (issue 671: a block cleared, cut, formatted or pasted). */
  setCells: (writes: ReadonlyArray<readonly [itemId: number, field: string, value: string]>) => void;
  /** Ends the step being typed into. */
  seal: () => void;
  /** Takes note of the draft as a cell opens. The answer drops what was typed since (Escape). */
  mark: () => () => void;
  /** The id a row has now: a new row of an earlier Save goes on under its real id. */
  resolve: (itemId: number) => number;
  /** A new activity directly after another (null: first). Its draft id, or null when none was added. */
  add: (after: number | null) => number | null;
  remove: (itemId: number) => void;
  /** Several rows as one step for Undo (runsheet 756). */
  removeMany: (itemIds: readonly number[]) => void;
  restore: (itemId: number) => void;
  /** Puts an activity directly after another (null: first). */
  move: (itemId: number, after: number | null) => void;
  /** A new section, with no set time, above `before` (null: at the end). Its draft id, or null when none was added. */
  addSection: (before: number | null) => number | null;
  /**
   * What the section sheet's Done gives (Convert to section, Section timing), as one step of the draft that a Save
   * stores whole or not at all. False when nothing changed.
   */
  section: (change: SectionChange) => boolean;
  /** A stored heading back to an activity. False when nothing changed. */
  toActivity: (itemId: number) => boolean;
  /** A heading only the draft holds: it has a title and a set time, and takes people and notes after a Save. */
  newHeading: (itemId: number) => boolean;
  songs: Readonly<Record<number, readonly WorkspaceSong[]>>;
  /** Rock holds a service key for the row, also where the draft shows none. */
  holdsKey: (itemId: number) => boolean;
  onSongPicked: (song: WorkspaceSong) => void;
  /** A song a paste brought: its name and original key count only for a song nothing is known of yet. */
  onSongPasted: (song: WorkspaceSong) => void;
  onKeySet?: (itemId: number, songItemId: number | null, nextKeys: string) => void;
  otherServiceKeyTargets?: (songItemId: number, itemId: number, currentKeys?: string) => readonly OtherServiceKeyTarget[];
  applyKeyToOtherService?: (target: OtherServiceKeyTarget, keys: string) => Promise<OtherServiceKeyResult>;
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
