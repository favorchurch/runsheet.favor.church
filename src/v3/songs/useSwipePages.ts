'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { FLICK_SPEED, OFFLINE_RESISTANCE, lockDirection } from '@/v3/motion';
import { releaseSpeed } from '@/v3/roster/useAssignmentSwipe';
import { uiMotion } from '@/v3/ui/uiMotion';

/** A swipe from here to the edge of the screen is the phone's own Back or Forward. */
export const SWIPE_EDGE = 32;
/** The finger's way that turns the page, and the shorter one of a quick flick. */
export const SWIPE_TURN = 72;
const SWIPE_FLICK = 32;
/** More than this times as far sideways as up or down, when the finger lifts. */
const SWIPE_RATIO = 2;
/** The list goes this share of the finger's way, and no further than this many px. */
const FOLLOW = 0.4;
const FOLLOW_MAX = 64;
/** The press that a lifted finger can still give comes well within this. */
const PRESS_MS = 80;

/** Something is open over the list, or a field has the keyboard. */
const isBusy = () =>
  document.querySelector('[role="dialog"], [role="menu"], .sg-filters-b') !== null ||
  Boolean(document.activeElement?.matches('input, textarea, select, [contenteditable="true"]')) ||
  // Zoomed in, a finger moves the page.
  (window.visualViewport?.scale ?? 1) > 1.01 ||
  window.getSelection()?.isCollapsed === false;

const isOnPage = (target: EventTarget | null) =>
  target instanceof Element && target.closest('.v3-main') !== null && !target.closest('.v3-top, .v3-toast, .sg-letters, input, textarea, select');

/** A clear swipe to the left opens the next page of the list, one to the right the page before. The list gives a little under the finger. */
export function useSwipePages(
  list: RefObject<HTMLElement | null>,
  on: boolean,
  /** Each way there is a page. */
  turns: { previous?: () => void; next?: () => void },
) {
  const latest = useRef(turns);
  useEffect(() => {
    latest.current = turns;
  });

  useEffect(() => {
    if (!on) return;
    let drag: { id: number; on: EventTarget; x: number; y: number; locked: boolean; samples: { t: number; x: number }[] } | null = null;
    let offset = 0;
    /** The list that moved. The page's loading state hides it, and React lets go of `list` until it shows again. */
    let moved: HTMLElement | null = null;
    let spring: { stop(): void } | null = null;

    const draw = (x: number) => {
      offset = x;
      moved = list.current ?? moved;
      if (moved) moved.style.translate = x ? `${x}px 0` : '';
    };
    const end = () => {
      const ended = drag;
      drag = null;
      ended?.on.removeEventListener('touchmove', onMove as EventListener);
      ended?.on.removeEventListener('touchend', onEnd as EventListener);
      ended?.on.removeEventListener('touchcancel', letGo);
      return ended?.locked;
    };
    const letGo = () => {
      if (!end()) return;
      spring = uiMotion.springTo({ from: offset, to: 0, velocity: 0, set: draw, done: () => draw(0) });
    };

    const stopPress = (press: MouseEvent) => {
      press.preventDefault();
      press.stopPropagation();
    };
    const allowPress = () => document.removeEventListener('click', stopPress, { capture: true });

    const onStart = (event: TouchEvent) => {
      letGo();
      // A second finger is a pinch.
      if (event.touches.length !== 1 || !event.target) return;
      const { identifier, clientX: x, clientY: y } = event.touches[0];
      if (x < SWIPE_EDGE || x > window.innerWidth - SWIPE_EDGE || !isOnPage(event.target) || isBusy()) return;
      // On what the finger is on: a page that arrives takes the row away, and its touch no longer reaches the document.
      event.target.addEventListener('touchmove', onMove as EventListener, { passive: true });
      event.target.addEventListener('touchend', onEnd as EventListener, { passive: true });
      event.target.addEventListener('touchcancel', letGo, { passive: true });
      drag = { id: identifier, on: event.target, x, y, locked: false, samples: [{ t: event.timeStamp, x }] };
    };
    const fingerOf = (event: TouchEvent) => Array.from(event.changedTouches).find((touch) => touch.identifier === drag?.id);
    const onMove = (event: TouchEvent) => {
      const finger = fingerOf(event);
      if (!drag || !finger) return;
      const across = finger.clientX - drag.x;
      if (!drag.locked) {
        const lock = lockDirection(across, finger.clientY - drag.y);
        if (lock === 'scroll') end();
        if (lock !== 'swipe') return;
        drag.locked = true;
        spring?.stop();
      }
      drag.samples.push({ t: event.timeStamp, x: finger.clientX });
      if (uiMotion.mode === 'reduced') return;
      const { previous, next } = latest.current;
      const way = across * ((across < 0 ? next : previous) ? FOLLOW : FOLLOW * OFFLINE_RESISTANCE);
      draw(Math.max(-FOLLOW_MAX, Math.min(FOLLOW_MAX, way)));
    };
    const onEnd = (event: TouchEvent) => {
      const finger = fingerOf(event);
      if (!drag || !finger) return;
      const { x, y, locked, samples } = drag;
      letGo();
      if (!locked) return;
      // The row under the finger was not pressed.
      document.addEventListener('click', stopPress, { capture: true, once: true });
      window.setTimeout(allowPress, PRESS_MS);

      const across = finger.clientX - x;
      const speed = releaseSpeed([...samples, { t: event.timeStamp, x: finger.clientX }]);
      const back = speed * across < 0 && Math.abs(speed) > FLICK_SPEED;
      const far = Math.abs(across) >= SWIPE_TURN || (Math.abs(across) >= SWIPE_FLICK && Math.abs(speed) > FLICK_SPEED);
      if (!far || back || Math.abs(across) < Math.abs(finger.clientY - y) * SWIPE_RATIO || isBusy()) return;
      (across < 0 ? latest.current.next : latest.current.previous)?.();
    };

    document.addEventListener('touchstart', onStart, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onStart);
      end();
      allowPress();
      spring?.stop();
      draw(0);
    };
  }, [on, list]);
}
