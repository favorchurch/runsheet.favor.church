/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen } from '@testing-library/react';
import { LONG_PRESS_MS } from '../../menu/useLongPress';
import { Harness } from '../../__fixtures__/harness';

/*
 * Issue 671 on a phone: a finger held inside a range keeps the range and its menu, whatever the browser sends around
 * the lift. The events are sent one by one, as the real workspace and grid take them.
 */

configure({ asyncUtilTimeout: 4000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const grid = () => screen.getByRole('table', { name: /^(Table grid|Runsheet table)$/ });
const cell = (at: string) => grid().querySelector<HTMLElement>('[data-cell="' + at + '"]')!;
const marked = () => grid().querySelectorAll('[data-rg]').length;
const blockMenu = () => screen.queryByRole('group', { name: '6 selected cells' });
const settle = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));

/** One pointer event as the browser sends it (jsdom has no PointerEvent, so its fields are set by hand). */
function pointer(target: Element, type: string, kind = 'touch') {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: 10, button: 0 });
  Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: kind }, isPrimary: { value: true } });
  act(() => void target.dispatchEvent(event));
}

/** The mouse events a browser makes of a tap: a press that is not refused takes the focus. */
function mouse(target: HTMLElement) {
  if (fireEvent.mouseDown(target)) act(() => target.focus());
  fireEvent.mouseUp(target);
  fireEvent.click(target);
}

/** Duration and People of Fast Songs, MC1 and Slow Songs, as a range. */
function ranged() {
  render(<Harness />);
  fireEvent.click(cell('5:1'));
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight']) fireEvent.keyDown(cell('5:1'), { key, shiftKey: true });
  expect(marked()).toBe(6);
}

beforeEach(() => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
});
afterEach(() => {
  cleanup();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

it('keeps the range and its menu when the finger is lifted long after the menu opened', async () => {
  ranged();
  const target = cell('6:2');
  pointer(target, 'pointerdown');
  await settle(LONG_PRESS_MS + 900);
  pointer(target, 'pointerup');
  mouse(target);
  expect(marked()).toBe(6);
  expect(blockMenu()).toBeInTheDocument();
});

it.each(['pointercancel', 'pointerup'])('keeps them when the browser asks for the menu first and then sends %s', async (end) => {
  ranged();
  const target = cell('6:2');
  pointer(target, 'pointerdown');
  await settle(300);
  fireEvent.contextMenu(target);
  // Gone before the grid's own half second: nothing has said yet that this was a hold.
  pointer(target, end);
  await settle(LONG_PRESS_MS);
  mouse(target);
  expect(marked()).toBe(6);
  expect(blockMenu()).toBeInTheDocument();
});

it('keeps them when the phone takes the hold for itself and the finger lifts long after', async () => {
  ranged();
  const target = cell('6:2');
  const touch = (type: string, fingers: number) => {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'touches', { value: { length: fingers } });
    act(() => void target.dispatchEvent(event));
  };
  pointer(target, 'pointerdown');
  touch('touchstart', 1);
  await settle(LONG_PRESS_MS + 100);
  pointer(target, 'pointercancel');
  await settle(3000);
  touch('touchend', 0);
  mouse(target);
  expect(marked()).toBe(6);
  expect(blockMenu()).toBeInTheDocument();
});

it('keeps the range when the browser focuses the cell under a finger that is still down', async () => {
  ranged();
  const target = cell('6:2');
  pointer(target, 'pointerdown');
  await settle(100);
  act(() => target.focus());
  expect(marked()).toBe(6);
  await settle(LONG_PRESS_MS);
  expect(blockMenu()).toBeInTheDocument();
  act(() => target.focus());
  expect(marked()).toBe(6);
});

it('keeps the menu of a single cell outside the range when its finger lifts', async () => {
  ranged();
  const target = cell('8:2');
  pointer(target, 'pointerdown');
  await settle(LONG_PRESS_MS + 900);
  pointer(target, 'pointerup');
  mouse(target);
  expect(marked()).toBe(0);
  expect(target).toHaveAttribute('data-selected');
  expect(screen.queryByRole('group', { name: 'People cell and row actions for MC2' })).toBeInTheDocument();
});

it('lets the next tap through at once', async () => {
  ranged();
  pointer(cell('6:2'), 'pointerdown');
  await settle(LONG_PRESS_MS + 100);
  pointer(cell('6:2'), 'pointerup');
  const next = cell('8:2');
  pointer(next, 'pointerdown');
  pointer(next, 'pointerup');
  mouse(next);
  expect(next).toHaveAttribute('data-selected');
  expect(marked()).toBe(0);
});
