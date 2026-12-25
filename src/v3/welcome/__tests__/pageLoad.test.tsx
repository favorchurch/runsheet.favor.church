/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

// Required inside each test, so a missing or broken welcome fails the test and not only the suite's load.
const open = () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { Welcome } = require('../Welcome');
  render(<Welcome path="/" live="quiet" />);
  return screen.queryByRole('dialog', { name: 'Look and text size' });
};

const original = performance.getEntriesByType;
const loadedBy = (type: string) => {
  performance.getEntriesByType = () => [{ responseStart: 1000, type } as unknown as PerformanceEntry];
};
let now = 0;

beforeEach(() => {
  now = 2000;
  window.localStorage.clear();
  loadedBy('navigate');
  jest.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  performance.getEntriesByType = original;
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
  jest.restoreAllMocks();
});

describe('a page load (W3)', () => {
  it.each([
    [5000, true],
    [5001, false],
  ])('is timed from the first byte at 1000 ms: decided at %i it opens: %s', (at, opens) => {
    now = at;
    expect(Boolean(open())).toBe(opens);
  });

  it.each([
    ['navigate', false],
    ['reload', true],
    ['back_forward', true],
  ])('scrolled before hydration on a %s opens: %s', (type, opens) => {
    loadedBy(type);
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 240 });
    expect(Boolean(open())).toBe(opens);
  });
});
