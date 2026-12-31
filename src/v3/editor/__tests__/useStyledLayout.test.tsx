/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import * as mockReact from 'react';

/* Issue 545: the Table is never on screen without its styles. */

const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

/** The hook with styles that arrive, or fail, when the test says so. The module keeps what it loaded: each test has its own. */
async function setup(fails = 0) {
  jest.resetModules();
  jest.doMock('react', () => mockReact);
  let arrive = () => undefined as void;
  const gate = new Promise<void>((resolve) => (arrive = resolve));
  let reads = 0;
  jest.doMock('../styles', () => {
    reads += 1;
    if (reads <= fails) throw new Error('offline');
    return { __esModule: true, then: (done: (value: object) => void) => void gate.then(() => done({})) };
  });
  /* eslint-disable-next-line @typescript-eslint/no-var-requires */
  const { useStyledLayout } = require('../useStyledLayout') as typeof import('../useStyledLayout');
  const view = renderHook(() => useStyledLayout(() => 'timeline'));
  return { view, now: () => view.result.current, arrive, reads: () => reads };
}

it('keeps Cards until the styles are there, then shows the Table', async () => {
  const { now, arrive } = await setup();
  act(() => now().onLayoutChange('bulk'));
  await flush();
  expect(now()).toMatchObject({ layout: 'timeline', layoutWaiting: true });
  arrive();
  await flush();
  expect(now()).toMatchObject({ layout: 'bulk', layoutWaiting: false });
  // They stay: the next press shows at once.
  act(() => now().onLayoutChange('timeline'));
  act(() => now().onLayoutChange('bulk'));
  expect(now()).toMatchObject({ layout: 'bulk', layoutWaiting: false });
});

it('a Cards press takes back a Table that still waits', async () => {
  const { now, arrive } = await setup();
  act(() => now().onLayoutChange('bulk'));
  act(() => now().onLayoutChange('timeline'));
  expect(now()).toMatchObject({ layout: 'timeline', layoutWaiting: false });
  arrive();
  await flush();
  expect(now()).toMatchObject({ layout: 'timeline', layoutWaiting: false });
});

it('shows the Table also when the styles cannot be read, and reads them again at the press', async () => {
  const { now, arrive, reads } = await setup(1);
  await flush();
  expect(reads()).toBe(1);
  arrive();
  act(() => now().onLayoutChange('bulk'));
  await flush();
  expect(reads()).toBe(2);
  expect(now()).toMatchObject({ layout: 'bulk', layoutWaiting: false });
});

it('asks for the styles again at a press after they failed, also long after', async () => {
  jest.useFakeTimers();
  try {
    const { now, reads } = await setup(2);
    await act(async () => void (await jest.advanceTimersByTimeAsync(10)));
    act(() => now().onLayoutChange('bulk'));
    await act(async () => void (await jest.advanceTimersByTimeAsync(6_000)));
    expect(now().layout).toBe('bulk');
    expect(reads()).toBe(2);
    act(() => now().onLayoutChange('timeline'));
    act(() => now().onLayoutChange('bulk'));
    await act(async () => void (await jest.advanceTimersByTimeAsync(10)));
    expect(reads()).toBe(3);
  } finally {
    jest.useRealTimers();
  }
});

it('shows the Table when the styles never come', async () => {
  jest.useFakeTimers();
  try {
    const { now } = await setup();
    act(() => now().onLayoutChange('bulk'));
    act(() => void jest.advanceTimersByTime(4_000));
    expect(now()).toMatchObject({ layout: 'timeline', layoutWaiting: true });
    act(() => void jest.advanceTimersByTime(1_500));
    expect(now()).toMatchObject({ layout: 'bulk', layoutWaiting: false });
    act(() => now().onLayoutChange('timeline'));
    act(() => now().onLayoutChange('bulk'));
    expect(now()).toMatchObject({ layout: 'bulk', layoutWaiting: false });
  } finally {
    jest.useRealTimers();
  }
});
