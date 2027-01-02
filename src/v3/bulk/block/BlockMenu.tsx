'use client';

import { DocumentDuplicateIcon } from '@heroicons/react/24/outline';
import { useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { BulkFormatBar, SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';
import { MenuStrip, menuArrows, type ClipAction } from '../menu/MenuStrip';
import { useMenuPanel } from '../menu/useMenuPanel';
import type { TextCell } from './actions';
import { standInEditor, type FormatCall } from './formatCells';

export interface BlockMenuProps {
  /** "12 selected cells"; for someone who may only read, "Selected cells". */
  label: string;
  cell: () => HTMLElement | null;
  /** Where the table's room ends at the bottom: the menu goes no lower. */
  bottomEdge: (wrap: HTMLElement) => number;
  host: HTMLElement;
  onClip: (action: ClipAction) => void;
  /** For someone who may change the cells; without it the menu is Copy alone. */
  edit?: {
    /** The block's text cells that have words: with any, the format tools. */
    texts: readonly TextCell[];
    onFormat: (calls: FormatCall[]) => void;
    onClear: () => void;
    /** The delete entry, for the rows the block touches. */
    delete: { label: string; disabled: boolean; onDelete: () => void };
  };
  onClose: (refocus: boolean) => void;
}

/** The format tools of the cell menu, pressed where every text cell of the block has the format. */
function BlockFormat({ texts, onFormat }: { texts: readonly TextCell[]; onFormat: (calls: FormatCall[]) => void }) {
  const run = useRef((calls: FormatCall[]) => {
    // A swatch is gone once chosen: the focus goes back to its button, not to the page, so the menu keeps its keys.
    const from = document.activeElement;
    if (from?.closest('.tc-pop')) document.querySelector<HTMLElement>('.v3-bk-menu [aria-haspopup="dialog"][aria-expanded="true"]')?.focus();
    format.current(calls);
  });
  const format = useRef(onFormat);
  format.current = onFormat;
  const words = JSON.stringify(texts);
  // Read again only when a cell of the block has changed.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const editor = useMemo(() => standInEditor(texts, (calls) => run.current(calls)), [words]);
  return <BulkFormatBar editor={editor} column={texts.length + (texts.length === 1 ? ' text cell' : ' text cells')} activity="the selection" />;
}

/**
 * The menu of a block, and of any cell for someone who may only read (issue 671 B and I): the cell menu's own
 * panel, with Cut, Copy, Paste and the format tools in its top row, then Clear contents and, under a line, the delete
 * entry.
 */
export function BlockMenu({ label, cell, bottomEdge, host, onClip, edit, onClose }: BlockMenuProps) {
  const { panel, style } = useMenuPanel(cell, onClose, bottomEdge);
  return createPortal(
    <section
      ref={panel}
      className="v3-bk-menu"
      role="group"
      aria-label={label}
      style={style}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
        } else if (panel.current) menuArrows(event, panel.current);
      }}
      onBlur={(event) => {
        const to = event.relatedTarget as Element | null;
        if (to && !panel.current?.contains(to) && !to.closest('.tc-pop')) onClose(false);
      }}
      // Undo and Redo keys reach the table from here.
      {...{ [SHARED_BAR_ATTR]: '' }}
    >
      {edit ? (
        <>
          <MenuStrip label={label} onClip={onClip}>
            {edit.texts.length > 0 ? <BlockFormat texts={edit.texts} onFormat={edit.onFormat} /> : null}
          </MenuStrip>
          <button type="button" className="v3-bk-mi" onClick={edit.onClear}>
            Clear contents
          </button>
          <button type="button" className="v3-bk-mi v3-bk-mi-bad" disabled={edit.delete.disabled} onClick={edit.delete.onDelete}>
            {edit.delete.label}
          </button>
        </>
      ) : (
        <button type="button" className="v3-bk-mi v3-bk-mi-ic" onClick={() => onClip('copy')}>
          <DocumentDuplicateIcon aria-hidden="true" />
          Copy
        </button>
      )}
    </section>,
    host,
  );
}
