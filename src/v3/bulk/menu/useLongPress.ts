'use client';

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';

/** How long a finger is held on a cell before its menu opens (issue 351 M1). */
export const LONG_PRESS_MS = 500;
/** A finger that moves further than this is scrolling, not holding. */
const SLOP = 9;
/** The tap the browser sends when a held finger lifts is not a tap on the cell. */
const AFTER_PRESS_MS = 700;

/**
 * Press and hold on a touch screen (M1): a finger held still on a cell for half a second. Moving, lifting early or a
 * second finger (a pinch) cancels it. `swallow` says whether a click is the one that ends a hold.
 */
export function useLongPress(onPress: (target: HTMLElement) => void) {
  const press = useRef<{ id: number; x: number; y: number; timer: number } | null>(null);
  const until = useRef(0);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };

  useEffect(() => {
    const second = (event: PointerEvent) => {
      if (event.isPrimary === false) cancel();
    };
    document.addEventListener('pointerdown', second, true);
    return () => {
      cancel();
      document.removeEventListener('pointerdown', second, true);
    };
  }, []);

  return {
    start(event: ReactPointerEvent<HTMLElement>) {
      if (event.pointerType !== 'touch' || event.isPrimary === false) return;
      cancel();
      const target = event.currentTarget;
      press.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        timer: window.setTimeout(() => {
          press.current = null;
          until.current = Date.now() + AFTER_PRESS_MS;
          onPressRef.current(target);
        }, LONG_PRESS_MS),
      };
    },
    move(event: ReactPointerEvent<HTMLElement>) {
      const now = press.current;
      if (now && now.id === event.pointerId && Math.hypot(event.clientX - now.x, event.clientY - now.y) > SLOP) cancel();
    },
    cancel,
    swallow: () => Date.now() < until.current,
  };
}
