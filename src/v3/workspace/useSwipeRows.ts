'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { SCROLL_CLOSE_DISTANCE } from '@/v3/motion';
import type { SwipeSide } from './ActivityItem';

export interface OpenRow {
  id: number;
  side: SwipeSide;
}

export interface SwipeRows {
  open: OpenRow | null;
  /** A finger is down on a row that can swipe. */
  touching: boolean;
  /** 14.9: a finger is down or a swiped row is open, so nothing incoming is applied yet. */
  holding: boolean;
  /** One row at a time: a row opened (side) or closed (null) itself. */
  set(id: number, side: SwipeSide | null): void;
  /** A swipe began on this row: any other open row closes. */
  start(id: number): void;
  touch(down: boolean): void;
  close(): void;
  /** Closes the open row when it is no longer on the page (filtered out, folded away, deleted, Bulk edit). */
  prune(rendered: ReadonlySet<number>): void;
}

/**
 * Which activity row is swiped open (SPEC 14.4): one at a time. While a row is open, tapping anywhere
 * else, scrolling more than 12 px and Escape close it. Closing happens in the parent so every row
 * hears it. Without swipe rights (editing off, read-first, a volunteer) nothing is ever open.
 */
export function useSwipeRows(enabled: boolean, initial?: OpenRow): SwipeRows {
  const [open, setOpen] = useState<OpenRow | null>(initial ?? null);
  const [touching, setTouching] = useState(false);
  const current = enabled ? open : null;

  const close = useCallback(() => setOpen(null), []);
  const prune = useCallback((rendered: ReadonlySet<number>) => setOpen((now) => (now && !rendered.has(now.id) ? null : now)), []);
  const set = useCallback(
    (id: number, side: SwipeSide | null) => setOpen((now) => (side ? { id, side } : now?.id === id ? null : now)),
    [],
  );
  const start = useCallback((id: number) => setOpen((now) => (now && now.id !== id ? null : now)), []);

  const wasEnabled = useRef(enabled);
  useEffect(() => {
    if (wasEnabled.current && !enabled) {
      setOpen(null);
      setTouching(false);
    }
    wasEnabled.current = enabled;
  }, [enabled]);

  const isOpen = current !== null;
  useEffect(() => {
    if (!isOpen) return;
    const originY = window.scrollY;
    // The open row is the only one marked data-swipe; a press anywhere else closes it.
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest?.('[data-swipe]')) setOpen(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(null);
    };
    const onScroll = () => {
      if (Math.abs(window.scrollY - originY) > SCROLL_CLOSE_DISTANCE) setOpen(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll);
    };
  }, [isOpen]);

  return { open: current, touching: enabled && touching, holding: isOpen || (enabled && touching), set, start, touch: setTouching, close, prune };
}

/**
 * The value as it was when a hold began, until the hold ends (SPEC 14.9: nothing re-renders under a
 * finger). The freshest value shows as soon as nothing is held.
 */
export function useHeld<T>(value: T, held: boolean): T {
  const shown = useRef(value);
  if (!held) shown.current = value;
  return shown.current;
}
