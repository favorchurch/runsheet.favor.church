'use client';

import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { SCROLL_CLOSE_DISTANCE, type HoldGate } from '@/v3/motion';

/** Swipe works for a finger or pen at every width, and for a mouse below this width (SPEC 14.14). */
export const TOUCH_BELOW = 900;

/** A click that follows a swipe, or the tap that only closed an open row, is not a tap on anything. */
const CLICK_GUARD_MS = 350;

/** What the screen needs from one swipeable row. */
export interface SwipeRowHandle {
  readonly id: number;
  readonly element: HTMLElement;
  /** Can be swiped now: eligible and online. The first-use hint only peeks at these. */
  canPeek(): boolean;
  /** True while the row is open or a finger is on it. */
  busy(): boolean;
  close(): void;
  /** Spring the row to a travel for the hint. Calls done when it has settled. */
  peekTo(to: number, done: () => void): void;
  /** Stop a peek and put the row back at rest. */
  endPeek(): void;
}

export interface SwipeHost {
  readonly gate: HoldGate;
  /** Fixtures: draw a row at this travel (px, right is positive) with no gesture. */
  readonly poses: Readonly<Record<number, number>>;
  register(row: SwipeRowHandle): () => void;
  /** The row that is open, if any. Only one at a time. */
  readonly openRow: SwipeRowHandle | null;
  setOpen(row: SwipeRowHandle | null): void;
  /** Rows in page order. */
  rows(): SwipeRowHandle[];
  /** The next click inside `scope` (anywhere, when omitted) is the end of a gesture, not a tap. */
  suppressClick(scope?: Element | null): void;
  /** True once for the pointerdown that only closed an open row, so no new swipe starts on it. */
  consume(event: Event): boolean;
}

export const SwipeHostContext = createContext<SwipeHost | null>(null);

/** The host of the screen this row is in, or null when it is rendered alone (the row then does not swipe). */
export function useSwipeHost(): SwipeHost | null {
  return useContext(SwipeHostContext);
}

/**
 * One host per screen: it keeps the single open row, closes it for any tap, scroll or Escape
 * elsewhere (the tap that closes it does nothing else), and shares the hold gate that keeps incoming
 * updates from landing under a finger or beside an open row (SPEC 14.2).
 */
const NO_POSES: Readonly<Record<number, number>> = {};

export function useSwipeHostController(gate: HoldGate, poses: Readonly<Record<number, number>> = NO_POSES): SwipeHost {
  const rowsRef = useRef(new Set<SwipeRowHandle>());
  const state = useRef({
    open: null as SwipeRowHandle | null,
    openY: 0,
    noClickUntil: 0,
    noClickScope: null as Element | null,
    consumed: null as Event | null,
  });

  const host = useMemo<SwipeHost>(
    () => ({
      gate,
      poses,
      register(row) {
        rowsRef.current.add(row);
        return () => {
          rowsRef.current.delete(row);
          if (state.current.open === row) state.current.open = null;
        };
      },
      get openRow() {
        return state.current.open;
      },
      setOpen(row) {
        const previous = state.current.open;
        state.current.open = row;
        state.current.openY = typeof window === 'undefined' ? 0 : window.scrollY;
        // Opening another row closes this one. Clearing the open row (null) is the row's own close.
        if (previous && row && previous !== row) previous.close();
      },
      rows() {
        return [...rowsRef.current].sort((a, b) =>
          a.element.compareDocumentPosition(b.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
        );
      },
      suppressClick(scope) {
        state.current.noClickUntil = performance.now() + CLICK_GUARD_MS;
        state.current.noClickScope = scope ?? null;
      },
      consume(event) {
        if (state.current.consumed !== event) return false;
        state.current.consumed = null;
        return true;
      },
    }),
    [gate, poses],
  );

  useEffect(() => {
    const s = state.current;
    const onPointerDown = (event: PointerEvent) => {
      const open = s.open;
      if (!open) return;
      // Pressing a revealed action is the point of opening the row.
      if (event.target instanceof Element && event.target.closest('.v3-asg-trk')) return;
      s.consumed = event;
      s.noClickUntil = performance.now() + CLICK_GUARD_MS;
      s.noClickScope = null;
      open.close();
    };
    const onClick = (event: MouseEvent) => {
      if (performance.now() >= s.noClickUntil) return;
      // A tap on a revealed action is the point of opening the row, even right after the swipe.
      if (event.target instanceof Element && event.target.closest('.v3-asg-trk')) return;
      // After a swipe only a click on the swiped row is its end; elsewhere (a dialog the swipe opened) a click is a tap.
      if (s.noClickScope && !(event.target instanceof Node && s.noClickScope.contains(event.target))) return;
      s.noClickUntil = 0;
      event.preventDefault();
      event.stopPropagation();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && s.open && !event.defaultPrevented) {
        event.preventDefault();
        s.open.close();
      }
    };
    const onScroll = () => {
      if (s.open && Math.abs(window.scrollY - s.openY) > SCROLL_CLOSE_DISTANCE) s.open.close();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  return host;
}
