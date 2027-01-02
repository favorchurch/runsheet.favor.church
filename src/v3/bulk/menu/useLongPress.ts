'use client';

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';

/** How long a finger is held on a cell before its menu opens (issue 351 M1). */
export const LONG_PRESS_MS = 500;
/** A finger that moves further than this is scrolling, not holding. */
const SLOP = 9;
/** What the browser sends this long after a held finger lifts is still part of the hold, not a tap on the cell. */
const AFTER_PRESS_MS = 700;

/**
 * Press and hold on a touch screen (M1): a finger held still on a cell for half a second. Moving, lifting early or a
 * second finger (a pinch) cancels it. `swallow` says whether a click is the one that ends a hold: from the moment the
 * hold opens a menu until a short time after that finger is gone, however long it stays.
 */
export function useLongPress(onPress: (target: HTMLElement) => void) {
  const press = useRef<{ id: number; x: number; y: number; timer: number } | null>(null);
  /** The finger whose hold opened a menu, while it is down. */
  const held = useRef<number | null>(null);
  const until = useRef(0);
  /** Fingers on the screen now. */
  const fingers = useRef(0);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  const cancel = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };

  useEffect(() => {
    const down = (event: PointerEvent) => {
      if (event.isPrimary === false) return cancel();
      // A new first pointer is a gesture of its own: nothing it sends is left over from a hold.
      held.current = null;
      until.current = 0;
    };
    const release = () => {
      held.current = null;
      until.current = Date.now() + AFTER_PRESS_MS;
    };
    const up = (event: PointerEvent) => {
      if (held.current === event.pointerId) release();
    };
    // A phone that takes the hold for itself (its own long press, a text selection) cancels the pointer with the
    // finger still down: the hold then ends with the last touch.
    const taken = (event: PointerEvent) => {
      if (held.current === event.pointerId && fingers.current === 0) release();
    };
    const touched = (event: TouchEvent) => {
      fingers.current = event.touches.length;
      if (event.type !== 'touchstart' && fingers.current === 0 && held.current !== null) release();
    };
    const heard = [
      ['pointerdown', down],
      ['pointerup', up],
      ['pointercancel', taken],
      ['touchstart', touched],
      ['touchend', touched],
      ['touchcancel', touched],
    ] as const;
    const how = { capture: true, passive: true };
    for (const [name, on] of heard) document.addEventListener(name, on as EventListener, how);
    return () => {
      cancel();
      for (const [name, on] of heard) document.removeEventListener(name, on as EventListener, how);
    };
  }, []);

  const swallow = () => held.current !== null || Date.now() < until.current;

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
          held.current = press.current?.id ?? null;
          press.current = null;
          onPressRef.current(target);
        }, LONG_PRESS_MS),
      };
    },
    move(event: ReactPointerEvent<HTMLElement>) {
      const now = press.current;
      if (now && now.id === event.pointerId && Math.hypot(event.clientX - now.x, event.clientY - now.y) > SLOP) cancel();
    },
    cancel,
    /** The browser's own long press came first and opened the menu: the finger is held all the same. */
    take() {
      if (!press.current) return;
      held.current = press.current.id;
      cancel();
    },
    swallow,
    /** A finger is on a cell, or what follows its hold is still coming. */
    holds: () => press.current !== null || swallow(),
  };
}
