'use client';

import type { Editor } from '@tiptap/react';
import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { BulkFormatBar, SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';
import { RichTextEditor } from '@/v3/editor/RichTextEditor';
import { cx } from '@/v3/ui';
import { MenuStrip, menuArrows, type ClipAction } from './MenuStrip';
import { useMenuPanel } from './useMenuPanel';

export type RowAction = 'insert-above' | 'insert-below' | 'insert-section' | 'move-up' | 'move-down' | 'song' | 'convert' | 'timing' | 'to-activity' | 'clear' | 'delete';

export interface CellMenuProps {
  /** The column as people read it ("Detail", "Duration") and the activity's name. */
  column: string;
  activity: string;
  /** The cell the menu belongs to: it is never covered. */
  cell: () => HTMLElement | null;
  /** Where the table's room ends at the bottom: the menu goes no lower. */
  bottomEdge: (wrap: HTMLElement) => number;
  /** Where it is drawn: inside the app's own styles, outside the table. */
  host: HTMLElement;
  /** A text cell: the format tools, applied to the whole cell. */
  format?: { value: string; onChange: (value: string) => void };
  /** "Add song" or "Change song"; null leaves the entry out (a section heading with no song). */
  songLabel: string | null;
  /** What the row is, where the runsheet can hold sections (runsheet 255). Without it there are no section entries. */
  section?: 'activity' | 'heading';
  /** "Delete row" or "Delete section". */
  deleteLabel: string;
  /** The row actions that can run now. */
  can: Record<RowAction, boolean>;
  onClip: (action: ClipAction) => void;
  onRow: (action: RowAction) => void;
  /** Closes the menu; with `refocus` the cell takes focus back. */
  onClose: (refocus: boolean) => void;
}

/**
 * The cell menu of Bulk edit (issue 351 M1 to M7, C22, C23): a 228px panel floating beside a closed cell at every
 * size. One row of icons that scrolls sideways (Cut, Copy, Paste, then on a text cell the workspace bar's format
 * tools), then the row actions, Clear contents and, under a line, the delete entry. Formatting applies to the whole
 * cell without opening it, and the menu stays open for more. Arrow keys move through it; it opens with focus on Cut.
 */
export function CellMenu({ column, activity, cell, bottomEdge, host, format, songLabel, section, deleteLabel, can, onClip, onRow, onClose }: CellMenuProps) {
  const { panel, style } = useMenuPanel(cell, onClose, bottomEdge);
  const [source, setSource] = useState<Editor | null>(null);

  // Formatting from the menu acts on a copy of the cell that takes no typing (no keyboard comes up), all of it selected.
  const value = format?.value;
  useEffect(() => {
    if (source && !source.isDestroyed) source.commands.selectAll();
  }, [source, value]);

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    if (panel.current) menuArrows(event, panel.current);
  };

  const row = (action: RowAction, label: string) => (
    <button type="button" className={cx('v3-bk-mi', action === 'delete' && 'v3-bk-mi-bad')} disabled={!can[action]} onClick={() => onRow(action)}>
      {label}
    </button>
  );

  return createPortal(
    <section
      ref={panel}
      className="v3-bk-menu"
      role="group"
      aria-label={column + ' cell and row actions for ' + activity}
      style={style}
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        const to = event.relatedTarget as Element | null;
        if (to && !panel.current?.contains(to) && !to.closest('.tc-pop')) onClose(false);
      }}
      // Undo and Redo keys reach the table from here, and focus here keeps the table's state.
      {...{ [SHARED_BAR_ATTR]: '' }}
    >
      <MenuStrip label={column + ' cell'} onClip={onClip}>
        {format ? <BulkFormatBar editor={source} column={column} activity={activity} /> : null}
      </MenuStrip>
      {format ? (
        <div className="v3-bk-msrc" aria-hidden="true">
          <RichTextEditor label={column + ', ' + activity} value={format.value} toolbar="none" editable={false} onEditor={setSource} onChange={format.onChange} />
        </div>
      ) : null}
      {row('insert-above', 'Insert above')}
      {row('insert-below', 'Insert below')}
      {section ? row('insert-section', 'Insert section above') : null}
      {row('move-up', 'Move up')}
      {row('move-down', 'Move down')}
      {songLabel === null ? null : row('song', songLabel)}
      {section === 'activity' ? row('convert', 'Convert to section') : null}
      {section === 'heading' ? row('timing', 'Section timing') : null}
      {section === 'heading' ? row('to-activity', 'Convert to activity') : null}
      {row('clear', 'Clear contents')}
      {row('delete', deleteLabel)}
    </section>,
    host,
  );
}
