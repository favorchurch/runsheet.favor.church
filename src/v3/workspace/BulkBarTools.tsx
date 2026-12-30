'use client';

import { ArrowUturnLeftIcon, ArrowUturnRightIcon, LinkIcon } from '@heroicons/react/24/outline';
import { useCallback, useLayoutEffect, useRef } from 'react';
import type { BulkTools, BulkUndo } from '@/v3/bulk/history';
import { BulkFormatBar, SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';
import { IconButton } from '@/v3/ui';

/**
 * What leads the workspace bar (issue 351, B1 to B3; issue 307): Undo and Redo in Timeline and Bulk edit, then,
 * in Bulk edit, the format tools while a text cell is open and only then. Opening a cell moves nothing else on
 * screen. Under 900 the row scrolls sideways. Focus in these buttons keeps the cell being edited open.
 */
export function BulkBarTools({ undo, tools, label = 'Table tools' }: { undo: BulkUndo; tools: BulkTools | null; label?: string }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const edge = useCallback(() => {
    const row = rowRef.current;
    if (row) row.toggleAttribute('data-end', row.scrollLeft + row.clientWidth >= row.scrollWidth - 2);
  }, []);
  useLayoutEffect(() => {
    edge();
    window.addEventListener('resize', edge);
    return () => window.removeEventListener('resize', edge);
  }, [edge, tools]);

  const undoEmpty = !undo.canUndo && !undo.canRedo;
  return (
    <div
      ref={rowRef}
      className="v3-wsbar-tools"
      role="group"
      aria-label={label}
      data-formatting={tools?.formatting ? '' : undefined}
      data-undo-empty={undoEmpty ? '' : undefined}
      {...{ [SHARED_BAR_ATTR]: '' }}
      onScroll={edge}
      // A press on a button must not take focus out of the cell being edited.
      onMouseDown={(event) => event.preventDefault()}
    >
      <IconButton
        className="v3-wsbar-ic v3-wsbar-undo"
        label="Undo"
        icon={<ArrowUturnLeftIcon aria-hidden="true" className="v3-ic" />}
        disabled={!undo.canUndo}
        onClick={undo.undo}
      />
      <IconButton
        className="v3-wsbar-ic v3-wsbar-undo"
        label="Redo"
        icon={<ArrowUturnRightIcon aria-hidden="true" className="v3-ic" />}
        disabled={!undo.canRedo}
        onClick={undo.redo}
      />
      {tools?.formatting ? (
        <>
          <span className="v3-wsbar-tdiv" aria-hidden="true" />
          <BulkFormatBar editor={tools.editor} column={tools.column} activity={tools.activity} />
          {tools.link ? (
            <IconButton
              className="v3-wsbar-ic"
              label="Attach link"
              icon={<LinkIcon aria-hidden="true" className="v3-ic" />}
              aria-pressed={tools.link.open}
              onClick={tools.link.toggle}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
