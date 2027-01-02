'use client';

import { useEffect, useRef, type RefObject } from 'react';
import type { CellAt } from '../cells';
import { stickyBottom } from '../stickyTop';

/** How near an edge of the table's room the pointer moves the table on, and how fast at most, in px a frame. */
export const SCROLL_ZONE = 36;
const SCROLL_STEP = 24;
/** What a scrollbar can take from the cells at the right and the bottom of the room. */
const SCROLLBAR = 18;
/** A wobble smaller than this is no move towards an edge: a click near one scrolls nothing. */
const SLOP = 12;

export interface BlockDrag {
  /** Where the pointer was as the drag began. */
  x: number;
  y: number;
  /** The pointer that holds a dot, heard alone; without it the drag is the mouse's. */
  pointer?: { id: number };
  /** From the pointer to the point whose cell is taken: a finger on a dot is held off its corner. */
  offset?: { x: number; y: number };
  /** The cell under the pointer now. */
  onCell: (at: CellAt) => void;
  onEnd?: () => void;
}

export interface BlockDragRoom {
  wrapRef: RefObject<HTMLDivElement | null>;
  tableRef: RefObject<HTMLTableElement | null>;
  /** What the pinned Activity column covers of the room: nothing once it is not pinned. */
  pinnedWidth: () => number;
  /** Where the table's room ends at the bottom. */
  bottomEdge: (wrap: HTMLElement) => number;
}

const clamp = (value: number, least: number, most: number) => Math.min(Math.max(value, least), Math.max(least, most));

/**
 * How far one frame scrolls: towards an edge the pointer is near and has been moving to, else nothing. `low` and
 * `high` are the ends of where the pointer has been.
 */
export function edgeStep(at: number, start: number, end: number, low: number, high: number): number {
  const speed = (depth: number) => Math.min(SCROLL_STEP, 6 + Math.round(depth / 2));
  if (at > end - SCROLL_ZONE && at > low + SLOP) return speed(at - (end - SCROLL_ZONE));
  if (at < start + SCROLL_ZONE && at < high - SLOP) return -speed(start + SCROLL_ZONE - at);
  return 0;
}

/**
 * Drags the far corner of a block (issue 671 A): says which cell is under the pointer, and near an edge of the
 * table's room scrolls the table on for as long as the pointer stays there. No text is selected and nothing else
 * is dragged meanwhile.
 */
export function useBlockDrag({ wrapRef, tableRef, pinnedWidth, bottomEdge }: BlockDragRoom) {
  const stop = useRef<(() => void) | null>(null);
  const room = useRef({ pinnedWidth, bottomEdge });
  room.current = { pinnedWidth, bottomEdge };
  useEffect(() => () => stop.current?.(), []);

  return (drag: BlockDrag) => {
    stop.current?.();
    let { x, y } = drag;
    let [left, right, top, bottom] = [x, x, y, y];
    let target: Element | null = null;
    let frame = 0;

    const under = () => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const box = wrap.getBoundingClientRect();
      const px = clamp(x + (drag.offset?.x ?? 0), box.left + 1, box.right - 1);
      const py = clamp(y + (drag.offset?.y ?? 0), stickyBottom(wrap) + 1, room.current.bottomEdge(wrap) - 1);
      // At the very edge a scrollbar can stand between the point and its cell (WebKit): the point just inside it then.
      const inside = { x: Math.min(px, box.right - SCROLLBAR - 1), y: Math.min(py, box.bottom - SCROLLBAR - 1) };
      // And under the rows, once the last one has come up, the last row is the nearest.
      const cell = cellAt(px, py) ?? cellAt(inside.x, inside.y) ?? cellAt(inside.x, Math.min(inside.y, rowsEnd() - 1));
      if (!cell) return;
      const [row, col] = cell.getAttribute('data-cell')!.split(':').map(Number);
      drag.onCell({ row, col });
    };

    const cellAt = (x: number, y: number) => {
      // All that is there: a dot, a menu or the headings can lie over the cell.
      const there = typeof document.elementsFromPoint === 'function' ? document.elementsFromPoint(x, y) : target ? [target] : [];
      for (const el of there) {
        const cell = el.closest('[data-cell]');
        if (cell && tableRef.current?.contains(cell)) return cell;
      }
    };

    /** Where the table's last row ends. */
    const rowsEnd = () => {
      const rows = tableRef.current?.rows;
      // From the end up: a drag asks on every step, and a table can be long.
      for (let i = (rows?.length ?? 0) - 1; i >= 0; i--) {
        const cell = rows![i].querySelector('[data-cell]');
        if (cell) return cell.getBoundingClientRect().bottom;
      }
      return Infinity;
    };

    const scroll = () => {
      const wrap = wrapRef.current;
      if (wrap) {
        const box = wrap.getBoundingClientRect();
        const dx = edgeStep(x, box.left + room.current.pinnedWidth(), box.right, left, right);
        const dy = edgeStep(y, stickyBottom(wrap), room.current.bottomEdge(wrap), top, bottom);
        if (dx || dy) {
          const before = [wrap.scrollLeft, wrap.scrollTop];
          wrap.scrollLeft += dx;
          wrap.scrollTop += dy;
          if (wrap.scrollLeft !== before[0] || wrap.scrollTop !== before[1]) under();
        }
      }
      frame = window.requestAnimationFrame(scroll);
    };

    const dot = drag.pointer !== undefined;
    /** A second finger on the screen is not this drag's. */
    const other = (event: Event) => dot && (event as PointerEvent).pointerId !== drag.pointer!.id;

    const move = (event: MouseEvent) => {
      if (other(event)) return;
      // Let go outside the window: no release was heard.
      if (!dot && event.buttons === 0) return finish();
      [x, y] = [event.clientX, event.clientY];
      [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)];
      target = event.target as Element | null;
      under();
    };
    const hold = (event: Event) => event.preventDefault();
    const moves = dot ? 'pointermove' : 'mousemove';
    const ends = dot ? ['pointerup', 'pointercancel'] : ['mouseup'];
    const release = (event: Event) => {
      if (!other(event)) finish();
    };
    const finish = () => {
      stop.current = null;
      window.cancelAnimationFrame(frame);
      document.removeEventListener(moves, move as EventListener, true);
      for (const name of ends) document.removeEventListener(name, release, true);
      for (const name of ['selectstart', 'dragstart']) document.removeEventListener(name, hold, true);
      window.removeEventListener('blur', finish);
      drag.onEnd?.();
    };

    document.addEventListener(moves, move as EventListener, true);
    for (const name of ends) document.addEventListener(name, release, true);
    for (const name of ['selectstart', 'dragstart']) document.addEventListener(name, hold, true);
    window.addEventListener('blur', finish);
    frame = window.requestAnimationFrame(scroll);
    stop.current = finish;
  };
}
