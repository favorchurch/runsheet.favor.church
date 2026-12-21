'use client';

import { ClipboardIcon, DocumentDuplicateIcon, ScissorsIcon } from '@heroicons/react/24/outline';
import type { Editor } from '@tiptap/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent, type SVGProps } from 'react';
import { createPortal } from 'react-dom';
import { BulkFormatBar, SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';
import { RichTextEditor } from '@/v3/editor/RichTextEditor';
import { cx } from '@/v3/ui';
import { placeMenu } from './placement';

export type RowAction = 'insert-above' | 'insert-below' | 'move-up' | 'move-down' | 'song' | 'delete';

export interface CellMenuProps {
  /** The column as people read it ("Detail", "Duration") and the activity's name. */
  column: string;
  activity: string;
  /** The cell the menu belongs to: it is never covered. */
  cell: () => HTMLElement | null;
  /** Where it is drawn: inside the app's own styles, outside the table. */
  host: HTMLElement;
  /** A text cell: the format tools, applied to the whole cell. */
  format?: { value: string; onChange: (value: string) => void };
  /** "Add song" or "Change song". */
  songLabel: string;
  /** The row actions that can run now. */
  can: Record<RowAction, boolean>;
  onClip: (action: 'cut' | 'copy' | 'paste') => void;
  onRow: (action: RowAction) => void;
  /** Closes the menu; with `refocus` the cell takes focus back. */
  onClose: (refocus: boolean) => void;
}

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
const CLIP: Array<{ action: 'cut' | 'copy' | 'paste'; label: string; icon: Icon }> = [
  { action: 'cut', label: 'Cut', icon: ScissorsIcon },
  { action: 'copy', label: 'Copy', icon: DocumentDuplicateIcon },
  { action: 'paste', label: 'Paste', icon: ClipboardIcon },
];

/**
 * Moves a cell up by `by` pixels (down when negative) when a box around it, else the window, can scroll that far.
 * Says whether it did: a scroll that falls short would only move the cell without making the room.
 */
function scrollCell(cell: HTMLElement, by: number): boolean {
  const room = (at: number, most: number) => (by > 0 ? most - at : at);
  for (let box = cell.parentElement; box && box !== document.documentElement; box = box.parentElement) {
    if (!/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
    if (room(box.scrollTop, box.scrollHeight - box.clientHeight) < Math.abs(by)) continue;
    box.scrollTop += by;
    return true;
  }
  if (room(window.scrollY, document.documentElement.scrollHeight - window.innerHeight) < Math.abs(by)) return false;
  window.scrollBy(0, by);
  return true;
}

/**
 * The cell menu of Bulk edit (issue 351 M1 to M7, C22, C23): a 228px panel floating beside a closed cell at every
 * size. One row of icons that scrolls sideways (Cut, Copy, Paste, then on a text cell the workspace bar's format
 * tools), then the row actions. Formatting applies to the whole cell without opening it, and the menu stays open
 * for more. Arrow keys move through it; it opens with focus on Cut.
 */
export function CellMenu({ column, activity, cell, host, format, songLabel, can, onClip, onRow, onClose }: CellMenuProps) {
  const panel = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number; maxHeight?: number } | null>(null);
  const [source, setSource] = useState<Editor | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Formatting from the menu acts on a copy of the cell that takes no typing (no keyboard comes up), all of it selected.
  const value = format?.value;
  useEffect(() => {
    if (source && !source.isDestroyed) source.commands.selectAll();
  }, [source, value]);

  // The cell is scrolled to make room for the menu once, as it opens: a later scroll is the person's own.
  const scrolledFor = useRef<HTMLElement | null>(null);
  const locate = useCallback(() => {
    const el = panel.current;
    const anchor = cell();
    if (!el || !anchor) return;
    // Its whole height, also while it scrolls inside a height of its own.
    const height = el.scrollHeight + el.offsetHeight - el.clientHeight;
    const size = { width: el.offsetWidth, height };
    const place = () => placeMenu(anchor.getBoundingClientRect(), size, { width: window.innerWidth, height: window.innerHeight });
    let next = place();
    // A cell nearly as tall as the window is scrolled to make room for the menu beside it, never covered (M3): up for
    // room below it, else down for room above it. Only a page that cannot scroll that far either way leaves it covered.
    if (next.scroll && scrolledFor.current !== anchor) {
      scrolledFor.current = anchor;
      const { below, above } = next.scroll;
      if (scrollCell(anchor, Math.ceil(below)) || scrollCell(anchor, -Math.ceil(above))) next = place();
    }
    const { top, left, maxHeight } = next;
    setPlace((prev) => (prev && prev.top === top && prev.left === left && prev.maxHeight === maxHeight ? prev : { top, left, maxHeight }));
  }, [cell]);

  // Placed before it shows; placed again whenever the cell or the window moves.
  useLayoutEffect(() => {
    locate();
  });
  useEffect(() => {
    const onScroll = (event: Event) => {
      if (!panel.current?.contains(event.target as Node)) locate();
    };
    window.addEventListener('resize', locate);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', locate);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [locate]);

  // Focus lands on Cut once the menu is in place (it is hidden until then).
  const placed = place !== null;
  useEffect(() => {
    if (placed) strip.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [placed]);

  useEffect(() => {
    // A press anywhere else closes it; the colour swatches it opens are part of it.
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (panel.current?.contains(target) || target?.closest?.('.tc-pop')) return;
      onCloseRef.current(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);

  const onStripScroll = () => {
    const el = strip.current;
    el?.toggleAttribute('data-end', el.scrollWidth - el.scrollLeft - el.clientWidth < 2);
  };
  useLayoutEffect(onStripScroll);

  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    const el = panel.current;
    if (!el) return;
    const sideways = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
    if (!sideways && !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    // Down and up go through Cut, Copy, Paste and the row actions; left and right go along the row of icons.
    const all = [...el.querySelectorAll<HTMLButtonElement>(sideways ? '.v3-bk-mstrip button' : '.v3-bk-mstrip > button, .v3-bk-mi')].filter(
      (button) => !button.disabled && button.getAttribute('aria-disabled') !== 'true',
    );
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (sideways && at < 0) return;
    event.preventDefault();
    const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight';
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : (at + all.length + (forward ? 1 : -1)) % all.length;
    all[next]?.focus();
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
      style={place ? { top: place.top, left: place.left, maxHeight: place.maxHeight } : { visibility: 'hidden' }}
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        const to = event.relatedTarget as Element | null;
        if (to && !panel.current?.contains(to) && !to.closest('.tc-pop')) onClose(false);
      }}
      // Undo and Redo keys reach the table from here, and focus here keeps the table's state.
      {...{ [SHARED_BAR_ATTR]: '' }}
    >
      <div ref={strip} className="v3-bk-mstrip" role="toolbar" aria-label={column + ' cell'} onScroll={onStripScroll}>
        {CLIP.map(({ action, label, icon: Glyph }) => (
          <button key={action} type="button" aria-label={label} title={label} onClick={() => onClip(action)}>
            <Glyph aria-hidden="true" />
          </button>
        ))}
        {format ? <BulkFormatBar editor={source} column={column} activity={activity} /> : null}
        <i className="v3-bk-mfade" aria-hidden="true" />
      </div>
      {format ? (
        <div className="v3-bk-msrc" aria-hidden="true">
          <RichTextEditor label={column + ', ' + activity} value={format.value} toolbar="none" editable={false} onEditor={setSource} onChange={format.onChange} />
        </div>
      ) : null}
      {row('insert-above', 'Insert above')}
      {row('insert-below', 'Insert below')}
      {row('move-up', 'Move up')}
      {row('move-down', 'Move down')}
      {row('song', songLabel)}
      {row('delete', 'Delete activity…')}
    </section>,
    host,
  );
}
