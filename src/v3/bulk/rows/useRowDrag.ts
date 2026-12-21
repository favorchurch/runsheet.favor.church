'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { dropIndex } from './drag';

/** A row being dragged by its grip: where it was and the row it lands on. */
export interface RowDrag {
  id: number;
  from: number;
  to: number;
}

/** How close to the frame's top or bottom edge the pointer scrolls the table, and how fast. */
const EDGE = 40;
const STEP = 12;

export interface UseRowDragOptions {
  /** The table's rows of activities, top to bottom. */
  rows: () => HTMLElement[];
  /** The frame that scrolls the table. */
  frame: () => HTMLElement | null;
  /** The grip was pressed on this row. */
  onStart: (index: number) => void;
  /** The row was let go on another row. */
  onDrop: (id: number, from: number, to: number) => void;
}

/**
 * Reordering by the grip (issue 351 R1, C8, C17): press the grip and move, the lifted row dims and a line marks where
 * it will land; let go and it moves there. The table scrolls while the pointer is at its top or bottom edge. Escape
 * or a cancelled pointer puts nothing anywhere.
 */
export function useRowDrag({ rows, frame, onStart, onDrop }: UseRowDragOptions) {
  const [drag, setDrag] = useState<RowDrag | null>(null);
  const current = useRef<RowDrag | null>(null);
  const pointerY = useRef(0);
  const tick = useRef<number | null>(null);
  const options = useRef({ rows, frame, onStart, onDrop });
  options.current = { rows, frame, onStart, onDrop };

  const set = (next: RowDrag | null) => {
    current.current = next;
    setDrag(next);
  };

  const aim = useCallback((y: number) => {
    const now = current.current;
    if (!now) return;
    const to = dropIndex(
      y,
      options.current.rows().map((row) => {
        const rect = row.getBoundingClientRect();
        return { top: rect.top, bottom: rect.bottom };
      }),
    );
    if (to >= 0 && to !== now.to) set({ ...now, to });
  }, []);

  const stopScroll = () => {
    if (tick.current !== null) window.cancelAnimationFrame?.(tick.current);
    tick.current = null;
  };

  const scroll = useCallback(() => {
    tick.current = null;
    const el = options.current.frame();
    if (!current.current || !el) return;
    const box = el.getBoundingClientRect();
    const head = el.querySelector('thead')?.getBoundingClientRect().height ?? 0;
    const y = pointerY.current;
    const step = y < box.top + head + EDGE ? -STEP : y > box.bottom - EDGE ? STEP : 0;
    if (step !== 0) {
      el.scrollTop += step;
      aim(y);
    }
    if (typeof window.requestAnimationFrame === 'function') tick.current = window.requestAnimationFrame(scroll);
  }, [aim]);

  const end = useCallback((drop: boolean) => {
    const now = current.current;
    stopScroll();
    set(null);
    if (drop && now && now.to !== now.from) options.current.onDrop(now.id, now.from, now.to);
  }, []);

  useEffect(() => {
    if (!drag) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      end(false);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [drag, end]);
  useEffect(() => stopScroll, []);

  /** What a row's grip carries. */
  const grip = (index: number, id: number) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      } catch {
        // A pointer the browser does not know (a script's) cannot be captured; the moves still reach the grip.
      }
      pointerY.current = event.clientY;
      options.current.onStart(index);
      set({ id, from: index, to: index });
      if (typeof window.requestAnimationFrame === 'function') tick.current = window.requestAnimationFrame(scroll);
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      if (!current.current) return;
      pointerY.current = event.clientY;
      aim(event.clientY);
    },
    onPointerUp: () => end(true),
    onPointerCancel: () => end(false),
    // The press is the grip's, not the cell's: it neither selects nor opens the cell.
    onClick: (event: ReactMouseEvent) => event.stopPropagation(),
    onDoubleClick: (event: ReactMouseEvent) => event.stopPropagation(),
  });

  return { drag, grip };
}
