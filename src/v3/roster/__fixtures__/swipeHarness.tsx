import { act, fireEvent, screen, within } from '@testing-library/react';

/** jsdom has no PointerEvent: a mouse event with the pointer fields React reads. */
class FakePointerEvent extends MouseEvent {
  pointerId: number;
  pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? 'touch';
  }
}

export const ROW_WIDTH = 390;

/** Every row measures ROW_WIDTH wide, as it does on a phone. */
export function measureRows(width = ROW_WIDTH) {
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => width });
  return () => {
    if (original) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', original);
    else delete (HTMLElement.prototype as { offsetWidth?: number }).offsetWidth;
  };
}

/** One pointer event at a position and a time in ms (React reads a timestamp of 0 as missing, so times start at 1 s). */
export function pointer(target: Element, type: string, x: number, y: number, time: number, init: PointerEventInit = {}) {
  const event = new FakePointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: x,
    clientY: y,
    pointerId: 1,
    pointerType: 'touch',
    ...init,
  });
  Object.defineProperty(event, 'timeStamp', { value: 1000 + time });
  act(() => {
    fireEvent(target, event);
  });
  return event;
}

export interface Drag {
  move(x: number, time: number, y?: number): void;
  up(time: number): void;
  cancel(time: number): void;
}

/** A finger down at x0, then moves and a lift. Times are ms from the touch down. */
export function touch(target: Element, x0: number, y0 = 100, init: PointerEventInit = {}): Drag {
  pointer(target, 'pointerdown', x0, y0, 0, init);
  let x = x0;
  let y = y0;
  return {
    move(nextX, time, nextY = y0) {
      x = nextX;
      y = nextY;
      pointer(target, 'pointermove', x, y, time, init);
    },
    up: (time) => void pointer(target, 'pointerup', x, y, time, init),
    cancel: (time) => void pointer(target, 'pointercancel', x, y, time, init),
  };
}

/** The list item for a service title. */
export function rowFor(title: string, nth = 0): HTMLElement {
  const item = screen.getAllByRole('listitem').filter((li) => within(li).queryByText(title, { selector: '.v3-row-t' }))[nth];
  if (!item) throw new Error(`no row for ${title}`);
  return item;
}

export const slideOf = (li: HTMLElement) => li.querySelector<HTMLElement>('.v3-asg-slide') as HTMLElement;
export const boxOf = (li: HTMLElement) => li.querySelector<HTMLElement>('.v3-asg-sw') as HTMLElement;
export const travelOf = (li: HTMLElement) => Number.parseFloat(slideOf(li).style.translate || '0');
export const trackOf = (li: HTMLElement, side: 'accept' | 'decline') =>
  li.querySelector<HTMLElement>(side === 'accept' ? '.v3-asg-trk-l' : '.v3-asg-trk-r');

/** The sideways travel at which a swipe locks. The row picks up under the finger there, so travel is counted from it. */
export const LOCK_AT = 12;

/**
 * Drag slowly (no flick) so the row ends up `travel` px from rest (negative is left): it locks after
 * LOCK_AT px, then one step of at most 20 px every 100 ms.
 */
export function dragTo(slide: Element, x0: number, travel: number): Drag {
  const finger = touch(slide, x0);
  const sign = travel < 0 ? -1 : 1;
  finger.move(x0 + sign * LOCK_AT, 50);
  const steps = Math.max(1, Math.ceil(Math.abs(travel) / 20));
  for (let i = 1; i <= steps; i += 1) finger.move(x0 + sign * LOCK_AT + (travel * i) / steps, 50 + i * 100);
  return finger;
}
