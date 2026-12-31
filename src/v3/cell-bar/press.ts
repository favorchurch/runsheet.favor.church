import { useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

/** The focus stays where it is while a bar button is pressed: the keyboard stays up. */
export const keepFocus = (event: ReactPointerEvent | ReactMouseEvent) => event.preventDefault();

/** A click this soon after a touch press is the same press: WebKit sends none once pointerdown is held. */
const TOUCH_CLICK_MS = 800;
/** A touch that has moved this far, in px, is a scroll of the bar and not a press. */
const SLOP_PX = 10;

/** The handlers of one button of a bar on the on-screen keyboard. */
export interface PressHandlers {
  onPointerDown: (event: ReactPointerEvent) => void;
  onMouseDown: (event: ReactMouseEvent) => void;
  onPointerUp: (event: ReactPointerEvent) => void;
  onClick: () => void;
}

/** Makes the handlers of a button that runs `run` when pressed. */
export type Press = (run: () => void) => PressHandlers;

/**
 * The click of a touch press is hit-tested after its release, and Done takes the bar away at the release: that
 * click would land on what is underneath, such as a tab of the tab bar. It goes nowhere instead. A new press is
 * its own, and so is a click when the browser sends none for this one (WebKit).
 */
function swallowClick() {
  const stop = (event: Event) => {
    event.preventDefault();
    // Before the document's own listeners: the leave guard reads a link's click there.
    event.stopPropagation();
    off();
  };
  const off = () => {
    window.clearTimeout(timer);
    window.removeEventListener('click', stop, true);
    window.removeEventListener('pointerdown', off, true);
  };
  const timer = window.setTimeout(off, TOUCH_CLICK_MS);
  window.addEventListener('click', stop, true);
  window.addEventListener('pointerdown', off, true);
}

/**
 * The press of the buttons of a bar on the on-screen keyboard. Holding pointerdown keeps the keyboard up, but then iOS
 * Safari sends no click for a tap: a touch press runs on its release, and the click some browsers still send after it
 * is skipped. A mouse press runs on its click. A touch that moved is a scroll, so it runs nothing. Pressing keeps the
 * focus in the cell.
 */
export function usePress(): Press {
  const touchedAt = useRef(-Infinity);
  const origin = useRef({ x: 0, y: 0 });
  return (run) => ({
    onPointerDown: (event) => {
      keepFocus(event);
      origin.current = { x: event.clientX, y: event.clientY };
    },
    onMouseDown: keepFocus,
    onPointerUp: (event) => {
      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
      touchedAt.current = Date.now();
      swallowClick();
      if (Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) <= SLOP_PX) run();
    },
    onClick: () => {
      if (Date.now() - touchedAt.current >= TOUCH_CLICK_MS) run();
    },
  });
}
