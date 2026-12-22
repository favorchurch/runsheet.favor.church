import type { Editor } from '@tiptap/react';

/**
 * The cell open in the grid, as the workspace bar sees it (issue 351 B1 to B3). Null while no cell is open. Any open
 * cell is one the table's Undo must close first; only a text cell shows the format tools (`formatting`).
 */
export interface BulkTools {
  /** A text cell is open: the bar shows the format tools. */
  formatting: boolean;
  /** The open text cell's editor. Null for the moment the cell is open and its editor is not up yet. */
  editor: Editor | null;
  /** The column and activity named by the bar for assistive technology ("Formatting Detail in MC2"). */
  column?: string;
  activity?: string;
  /** Closes the open cell, keeping its text. False when the cell cannot be left (a Duration that is not a duration). */
  closeCell: () => boolean;
  /** The open text cell's link field (issue 351 R3): toggled by the bar's Attach link button. */
  link?: { open: boolean; toggle: () => void };
}
