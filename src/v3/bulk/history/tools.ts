import type { Editor } from '@tiptap/react';

/** What the open cell tells the workspace bar (issue 351 B1 to B3). Null while no text cell is open: the bar shows no format tools. */
export interface BulkTools {
  /** The open text cell's editor. Null for the moment the cell is open and its editor is not up yet. */
  editor: Editor | null;
  /** The column and activity named by the bar for assistive technology ("Formatting Detail in MC2"). */
  column?: string;
  activity?: string;
  /** Closes the open cell, keeping its text. A table step takes the cell out of the way first. */
  closeCell: () => void;
}
