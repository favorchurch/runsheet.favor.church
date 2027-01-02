import { act } from '@testing-library/react';

const QUIET_MS = 80;
const LIMIT_MS = 10_000;
const METHODS = ['back', 'forward', 'go'] as const;

let landed = 0;
// The leave guard stops the event of a step it takes back, so this has to listen first: import this file before the screen.
window.addEventListener('popstate', () => void (landed += 1), true);

/**
 * Tests: does the action and waits until every step of the history it asked for has landed, also one the app
 * asked for and one a guard takes back. A busy computer lands a step late, so a fixed wait alone is not enough.
 * An action that asks for no step gets only the short wait.
 */
export async function stepped(action: () => void, limit = LIMIT_MS): Promise<void> {
  const { history } = window;
  let asked = 0;
  const start = landed;
  const waiting = () => asked > landed - start;
  // On the object itself, over a spy that a test has put there.
  const undo = METHODS.map((method) => {
    const own = Object.getOwnPropertyDescriptor(history, method);
    const original = history[method] as (delta?: number) => void;
    Object.defineProperty(history, method, {
      configurable: true,
      writable: true,
      value: (...args: [number?]) => {
        asked += 1;
        original.apply(history, args);
      },
    });
    return () => void (own ? Object.defineProperty(history, method, own) : Reflect.deleteProperty(history, method));
  });
  try {
    const end = performance.now() + limit;
    let before: number;
    let next: (() => void) | null = action;
    do {
      before = landed;
      await act(async () => {
        next?.();
        next = null;
        await new Promise((resolve) => setTimeout(resolve, QUIET_MS));
      });
      if (waiting() && performance.now() > end) {
        throw new Error(`${asked} steps of the history were asked for and ${landed - start} landed within ${limit} ms.`);
      }
      // After a landing once more, for what the app does in answer to it.
    } while (waiting() || landed !== before);
  } finally {
    undo.forEach((put) => put());
  }
}
