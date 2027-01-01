'use client';

import { ArrowUturnLeftIcon, ArrowUturnRightIcon, LinkIcon } from '@heroicons/react/24/outline';
import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { BulkTools, BulkUndo } from '@/v3/bulk/history';
import { BulkFormatBar, SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';
import { IconButton } from '@/v3/ui';

const PHONE_MAX_WIDTH = 599;
const PHONE = `(max-width: ${PHONE_MAX_WIDTH}px)`;
const onPhoneChange = (changed: () => void) => {
  const query = typeof window.matchMedia === 'function' ? window.matchMedia(PHONE) : null;
  query?.addEventListener?.('change', changed);
  return () => query?.removeEventListener?.('change', changed);
};
/** On a phone the day's tabs lead the bar, and Undo and Redo follow them (issues 670 and 740). */
export const usePhoneBar = () =>
  useSyncExternalStore(
    onPhoneChange,
    () => typeof window.matchMedia === 'function' && window.matchMedia(PHONE)?.matches === true,
    () => false,
  );

/**
 * What leads the workspace bar (issue 351, B1 to B3; issue 307): Undo and Redo in Timeline and Bulk edit, then,
 * in Bulk edit, the format tools while a text cell is open and only then. Opening a cell moves nothing else on
 * screen. Under 900 the row scrolls sideways. Focus in these buttons keeps the cell being edited open.
 *
 * Issue 740: beside the day's tabs it is two boxes, so that nothing here moves a tab. `part` says which one this is:
 * 'undo' stands before the tabs, 'format' after them. Without tabs there is no part, and one box has both.
 * `keepRoom` keeps Undo and Redo in the bar while there is nothing to undo.
 */
export function BulkBarTools({
  undo,
  tools,
  label = 'Table tools',
  part,
  keepRoom = false,
}: {
  undo: BulkUndo;
  tools: BulkTools | null;
  label?: string;
  part?: 'undo' | 'format';
  keepRoom?: boolean;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const edge = useCallback(() => {
    const row = rowRef.current;
    if (row) row.toggleAttribute('data-end', row.scrollLeft + row.clientWidth >= row.scrollWidth - 2);
  }, []);
  useLayoutEffect(() => {
    edge();
    window.addEventListener('resize', edge);
    return () => window.removeEventListener('resize', edge);
  }, [edge, tools, undo.canUndo, undo.canRedo]);

  const undoEmpty = !keepRoom && !undo.canUndo && !undo.canRedo;
  const formatting = part !== 'undo' && tools?.formatting ? tools : null;
  if (part === 'format' && !formatting) return null;
  return (
    <div
      ref={rowRef}
      className="v3-wsbar-tools"
      // The format tools are a named toolbar of their own.
      role={part === 'format' ? undefined : 'group'}
      aria-label={part === 'format' ? undefined : label}
      data-part={part}
      data-formatting={formatting ? '' : undefined}
      data-undo-empty={part !== 'format' && undoEmpty ? '' : undefined}
      {...{ [SHARED_BAR_ATTR]: '' }}
      onScroll={edge}
      // A press on a button must not take focus out of the cell being edited.
      onMouseDown={(event) => event.preventDefault()}
    >
      {part === 'format' ? null : (
        <>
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
        </>
      )}
      {formatting ? (
        <>
          {part ? null : <span className="v3-wsbar-tdiv" aria-hidden="true" />}
          <BulkFormatBar editor={formatting.editor} column={formatting.column} activity={formatting.activity} />
          {formatting.link ? (
            <IconButton
              className="v3-wsbar-ic"
              label="Attach link"
              icon={<LinkIcon aria-hidden="true" className="v3-ic" />}
              aria-pressed={formatting.link.open}
              onClick={formatting.link.toggle}
            />
          ) : null}
          {part ? <span className="v3-wsbar-more" aria-hidden="true" /> : null}
        </>
      ) : null}
    </div>
  );
}
