'use client';

import type { Editor } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';
import { keepFocus, usePress } from '@/v3/cell-bar/press';
import { FormatToolButton, type FormatTool } from '@/v3/editor/BulkFormatBar';
import { useWordTools, WORD_TOOLS_NAME, type WordLink } from './useWordTools';

/** Whether a row of tools has more of them off its right edge. */
const overflows = (row: HTMLElement) => row.scrollLeft + row.clientWidth < row.scrollWidth - 1;

/**
 * The tools for the selected words on a phone (issue 671, G and H): in the cell bar above the keyboard, in place of the
 * cell's name and arrows, first ones first. The row scrolls sideways; a scroll never presses a tool, and it shuts the
 * swatches, which hang from a tool that moved.
 */
export function PhoneWordTools({ editor, link }: { editor: Editor; link: WordLink }) {
  const { first, rest, swatches, dismiss } = useWordTools(editor, link, { side: 'up', touch: true });
  const press = usePress();
  const toolButton = (tool: FormatTool) => <FormatToolButton key={tool.label} tool={tool} tabIndex={-1} press={press} />;
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const read = () => setMore(overflows(el));
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  return (
    <div
      className="v3-cb-tools"
      role="toolbar"
      aria-label={WORD_TOOLS_NAME}
      data-more={more ? '' : undefined}
      // A press on the gaps, or on a swatch, keeps the focus in the cell being edited.
      onPointerDown={keepFocus}
      onMouseDown={keepFocus}
    >
      <div
        ref={row}
        className="v3-cb-scroll"
        onScroll={(event) => {
          dismiss();
          setMore(overflows(event.currentTarget));
        }}
      >
        {first.map(toolButton)}
        {/* A thin line between Attach link and Italic, as in the pictures. */}
        <i className="v3-wb-sep" aria-hidden="true" />
        {rest.map(toolButton)}
      </div>
      {swatches}
    </div>
  );
}
