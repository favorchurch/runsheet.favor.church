'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { stickyBottom } from '../stickyTop';
import type { ZoomStore } from '../zoom/zoomStore';
import type { BlockRect } from './model';

export type BlockEnd = 'start' | 'end';

export interface BlockHandlesProps {
  /** The block, or the selected cell alone. */
  rect: BlockRect;
  cell: (row: number, col: number) => HTMLElement | undefined;
  wrapRef: RefObject<HTMLDivElement | null>;
  zoom: ZoomStore;
  pinnedWidth: () => number;
  bottomEdge: (wrap: HTMLElement) => number;
  /** A finger took a dot; `corner` is where on the screen that corner of the block is. */
  onGrab: (end: BlockEnd, corner: { x: number; y: number }, event: ReactPointerEvent) => void;
}

const COARSE = '(pointer: coarse)';
function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(COARSE);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
const coarse = () => typeof window.matchMedia === 'function' && window.matchMedia(COARSE).matches;

const LABEL: Record<BlockEnd, string> = { start: 'Drag to change where the selection starts', end: 'Drag to change where the selection ends' };
/** How far outside the room a corner still counts as in it: the dot sits on the edge itself. */
const EDGE = 2;

type Places = Record<BlockEnd, { x: number; y: number } | null>;
const same = (a: Places, b: Places) => (['start', 'end'] as const).every((end) => a[end]?.x === b[end]?.x && a[end]?.y === b[end]?.y);

/**
 * The two corner dots of a block on touch (issue 671 A): 14px circles with a 44px target on the top left and bottom
 * right corners, each gone while its corner is outside the table's room. A dot stays in the page while it is gone,
 * so that a finger holding it is still heard.
 */
export function BlockHandles(props: BlockHandlesProps) {
  const touch = useSyncExternalStore(subscribe, coarse, () => false);
  return touch ? <Dots {...props} /> : null;
}

function Dots({ rect, cell, wrapRef, zoom, pinnedWidth, bottomEdge, onGrab }: BlockHandlesProps) {
  // What the grid passes is new with every draw; the listeners stay.
  const latest = useRef({ rect, cell, pinnedWidth, bottomEdge });
  latest.current = { rect, cell, pinnedWidth, bottomEdge };
  const [places, setPlaces] = useState<Places>({ start: null, end: null });
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setHost(wrapRef.current?.closest<HTMLElement>('.v3') ?? document.body), [wrapRef]);

  const locate = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const { rect, cell, pinnedWidth, bottomEdge } = latest.current;
    const frame = wrap.getBoundingClientRect();
    const top = stickyBottom(wrap);
    const bottom = bottomEdge(wrap);
    const corner = (row: number, col: number, x: 'left' | 'right', y: 'top' | 'bottom') => {
      const el = cell(row, col);
      if (!el) return null;
      const box = el.getBoundingClientRect();
      const left = el.classList.contains('v3-bk-sticky') ? frame.left : frame.left + pinnedWidth();
      const at = { x: box[x], y: box[y] };
      return at.x >= left - EDGE && at.x <= frame.right + EDGE && at.y >= top - EDGE && at.y <= bottom + EDGE ? at : null;
    };
    const next: Places = { start: corner(rect.r0, rect.c0, 'left', 'top'), end: corner(rect.r1, rect.c1, 'right', 'bottom') };
    setPlaces((prev) => (same(prev, next) ? prev : next));
  }, [wrapRef]);

  // Placed with every draw of the grid, and again when the table scrolls, is zoomed or changes size.
  useLayoutEffect(() => locate());
  useEffect(() => {
    let frame = 0;
    const later = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(locate);
    };
    // The table, and what lies above it: a notice strip pushes the table down without a scroll.
    const parts = Array.from(wrapRef.current?.children ?? []);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(later) : null;
    for (const part of parts) observer?.observe(part);
    const unsubscribe = zoom.subscribe(later);
    document.addEventListener('scroll', locate, true);
    window.addEventListener('resize', later);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      unsubscribe();
      document.removeEventListener('scroll', locate, true);
      window.removeEventListener('resize', later);
    };
  }, [locate, zoom, wrapRef]);

  if (!host) return null;
  return createPortal(
    (['start', 'end'] as const).map((end) => {
      const at = places[end];
      return (
        <button
          key={end}
          type="button"
          className="v3-bk-dot"
          data-end={end}
          aria-label={LABEL[end]}
          style={at ? { left: at.x, top: at.y } : { display: 'none' }}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (at) onGrab(end, at, event);
          }}
        />
      );
    }),
    host,
  );
}
