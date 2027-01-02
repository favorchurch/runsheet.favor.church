/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { LONG_PRESS_MS, useLongPress } from '../useLongPress';

/* Issue 671: what a held finger sends when it lifts is no tap, however long it was held. */

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const finger = { pointerType: 'touch', isPrimary: true, pointerId: 7, clientX: 10, clientY: 10, currentTarget: document.body };
const start = (hook: { current: ReturnType<typeof useLongPress> }) => act(() => hook.current.start(finger as unknown as ReactPointerEvent<HTMLElement>));
const pass = (ms: number) => act(() => void jest.advanceTimersByTime(ms));

/** A pointer event on the page (jsdom has no PointerEvent, so its fields are set by hand). */
function send(type: string, pointerId = 7, isPrimary = true) {
  const event = new MouseEvent(type, { bubbles: true });
  Object.defineProperties(event, { pointerId: { value: pointerId }, isPrimary: { value: isPrimary } });
  act(() => void document.body.dispatchEvent(event));
}

/** A touch event, with the fingers still on the screen after it. */
function touch(type: string, fingers: number) {
  const event = new Event(type, { bubbles: true });
  Object.defineProperty(event, 'touches', { value: { length: fingers } });
  act(() => void document.body.dispatchEvent(event));
}

function held() {
  const onPress = jest.fn();
  const { result } = renderHook(() => useLongPress(onPress));
  start(result);
  return { onPress, hook: result };
}

// A cancel with no touch down ends the hold too, so the guard cannot stay on for ever.
it.each(['pointerup', 'pointercancel'])('swallows from the press until 700 ms after the %s of the finger', (end) => {
  const { onPress, hook } = held();
  pass(LONG_PRESS_MS);
  expect(onPress).toHaveBeenCalledTimes(1);
  pass(5000);
  send('pointerup', 8, false);
  expect(hook.current.swallow()).toBe(true);
  send(end);
  pass(699);
  expect(hook.current.swallow()).toBe(true);
  pass(1);
  expect(hook.current.swallow()).toBe(false);
});

it.each(['touchend', 'touchcancel'])('holds on through a cancelled pointer while the finger is down, until the last %s', (end) => {
  const { hook } = held();
  touch('touchstart', 1);
  pass(LONG_PRESS_MS);
  send('pointercancel');
  pass(3000);
  expect(hook.current.swallow()).toBe(true);
  touch('touchstart', 2);
  touch(end, 1);
  pass(3000);
  expect(hook.current.swallow()).toBe(true);
  touch(end, 0);
  pass(699);
  expect(hook.current.swallow()).toBe(true);
  pass(1);
  expect(hook.current.swallow()).toBe(false);
});

it('swallows nothing of the next press', () => {
  const { hook } = held();
  pass(LONG_PRESS_MS);
  send('pointerup');
  send('pointerdown', 9);
  expect(hook.current.swallow()).toBe(false);
});

it('takes over a hold the browser answered first, and opens nothing of its own', () => {
  const { onPress, hook } = held();
  pass(300);
  act(() => hook.current.take());
  pass(5000);
  expect(onPress).not.toHaveBeenCalled();
  expect(hook.current.swallow()).toBe(true);
  send('pointercancel');
  pass(700);
  expect(hook.current.swallow()).toBe(false);
});

it('takes nothing over without a finger down, as for a right click', () => {
  const { result } = renderHook(() => useLongPress(jest.fn()));
  act(() => result.current.take());
  expect(result.current.swallow()).toBe(false);
});

it('says a finger holds from the moment it is down', () => {
  const { hook } = held();
  expect(hook.current.holds()).toBe(true);
  expect(hook.current.swallow()).toBe(false);
  act(() => hook.current.cancel());
  expect(hook.current.holds()).toBe(false);
});
