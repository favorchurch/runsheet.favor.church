'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { stickyBottom } from '../stickyTop';

/** What lies over the bottom of the table's room: the Save bar, the pinned foot, the cell bar, the tab bar. */
const BARS = '.v3-dbar, .v3-bk-foot, .v3-cb-layer, .v3-tabbar';

export interface BlockNoteProps {
  text: string;
  /** The block's bottom left cell. */
  cell: () => HTMLElement | null;
  wrap: () => HTMLElement | null;
  host: HTMLElement;
}

/**
 * The note at a block: 6px under its bottom left cell. Without that room it stands 14px above the foot of the table's
 * room or the bar lying over it. It is for the eye: the grid's own status says the same words to a screen reader.
 */
export function BlockNote({ text, cell, wrap, host }: BlockNoteProps) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const anchors = useRef({ cell, wrap });
  anchors.current = { cell, wrap };

  const place = useCallback(() => {
    const el = box.current;
    const under = anchors.current.cell();
    const frame = anchors.current.wrap();
    if (!el || !under || !frame) return;
    const room = frame.getBoundingClientRect();
    const from = under.getBoundingClientRect();
    const bars = [...document.querySelectorAll(BARS)].map((bar) => bar.getBoundingClientRect());
    const floor = Math.min(room.bottom, ...bars.filter((bar) => bar.height > 0 && bar.top > window.innerHeight / 2).map((bar) => bar.top));
    const left = Math.round(Math.max(room.left + 8, Math.min(from.left, room.right - el.offsetWidth - 8)));
    const top = Math.round(Math.max(stickyBottom(frame) + 4, Math.min(from.bottom + 6, floor - el.offsetHeight - 14)));
    setAt((was) => (was && was.left === left && was.top === top ? was : { left, top }));
  }, []);

  useLayoutEffect(() => {
    place();
  });
  // The Save bar can come with the change the note speaks of: the note is placed again once the bar is there.
  useEffect(() => {
    const frame = window.requestAnimationFrame?.(place) ?? 0;
    const later = window.setTimeout(place, 160);
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => {
      window.cancelAnimationFrame?.(frame);
      window.clearTimeout(later);
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
    };
  }, [place, text]);

  return createPortal(
    <div ref={box} className="v3-bk-said" aria-hidden="true" style={at ?? { visibility: 'hidden' }}>
      {text}
    </div>,
    host,
  );
}
