/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Harness, clearMedia, mockMedia } from '../__fixtures__/harness';

jest.mock('@/v3/editor/styles', () => ({}));

/*
 * Issue 520: the header is inside the table's scroller. With the on-screen keyboard up the line being typed is brought
 * above the cell bar (A9), and Ctrl or Cmd+Home goes to the very top, header included (S2).
 */

const BOTTOM = 600;
let box = { top: 300, bottom: 320 };
/** The frames asked for and not yet run, by their id: a cancelled one never runs. */
const frames = new Map<number, FrameRequestCallback>();
let asked = 0;
let resized: () => void = () => undefined;
let viewport: { height: number; offsetTop: number; addEventListener: jest.Mock; removeEventListener: jest.Mock };
const scrollTo = jest.fn();
const scrollIntoView = jest.fn();

const wrap = () => document.querySelector('.v3-bk-wrap') as HTMLElement;
const grid = () => screen.getByRole('table', { name: 'Table grid' });
const duration = () => within(grid()).getByRole('textbox', { name: 'Duration, MC2' }) as HTMLInputElement;
const cellAt = (row: number, col: number) => grid().querySelector<HTMLElement>('[data-cell="' + row + ':' + col + '"]')!;
const nextFrame = () =>
  act(() => {
    const run = [...frames.values()];
    frames.clear();
    run.forEach((frame) => frame(0));
  });
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 80)));

beforeEach(() => {
  box = { top: 300, bottom: 320 };
  frames.clear();
  scrollTo.mockClear();
  scrollIntoView.mockClear();
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
  viewport = {
    height: 844,
    offsetTop: 0,
    addEventListener: jest.fn((type: string, run: () => void) => {
      if (type === 'resize') resized = run;
    }),
    removeEventListener: jest.fn(),
  };
  (window as { visualViewport?: unknown }).visualViewport = viewport;
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = scrollTo;
  (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView = scrollIntoView;
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
    frames.set(++asked, run);
    return asked;
  });
  jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => void frames.delete(id));
  jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const at = this.classList.contains('v3-bk-wrap') ? { top: 0, bottom: BOTTOM } : this.closest('tbody') ? box : { top: 0, bottom: 0 };
    return { x: 0, y: at.top, left: 0, right: 0, width: 0, height: at.bottom - at.top, ...at, toJSON: () => ({}) } as DOMRect;
  });
});
afterEach(() => {
  delete (window as { visualViewport?: unknown }).visualViewport;
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  clearMedia();
  jest.restoreAllMocks();
});

describe('the keyboard coming up (issue 520, A9)', () => {
  it('brings the line being typed above the cell bar, and again as the keyboard grows', () => {
    mockMedia({ touch: true });
    render(<Harness />);
    // Under the frame as it is once the keyboard has its room: the header above is not hidden for it.
    box = { top: 700, bottom: 720 };
    act(() => duration().focus());
    fireEvent.doubleClick(duration().closest('td')!);
    expect(wrap().closest('.v3-bk')).toHaveAttribute('data-kb');
    wrap().scrollTop = 100;
    act(() => {
      viewport.height = 500;
      resized();
    });
    nextFrame();
    // 8 clear of the frame's bottom, which is the cell bar's top.
    expect(wrap().scrollTop).toBe(100 + 720 - (BOTTOM - 8));
    box = { top: 600, bottom: 620 };
    wrap().scrollTop = 100;
    act(() => {
      viewport.height = 420;
      resized();
    });
    nextFrame();
    expect(wrap().scrollTop).toBe(100 + 620 - (BOTTOM - 8));
  });
});

describe('Ctrl or Cmd+Home (issue 520, S2)', () => {
  const select = (row: number, col: number) => act(() => cellAt(row, col).focus());

  it.each([['ctrlKey'], ['metaKey']])('goes to the very top and selects the first cell, with %s', async (modifier) => {
    render(<Harness />);
    select(3, 2);
    await settle();
    scrollIntoView.mockClear();
    wrap().scrollTop = 500;
    expect(fireEvent.keyDown(cellAt(3, 2), { key: 'Home', [modifier]: true })).toBe(false);
    expect(scrollTo).toHaveBeenCalledWith({ left: 0, top: 0, behavior: 'smooth' });
    expect(cellAt(0, 0)).toHaveAttribute('data-selected');
    expect(cellAt(0, 0)).toHaveFocus();
    await settle();
    // The selection's own scroll would bring the cell to the top edge and leave the header behind.
    expect(scrollIntoView).not.toHaveBeenCalled();
    // The next move scrolls to its cell as ever.
    fireEvent.keyDown(cellAt(0, 0), { key: 'ArrowDown' });
    await settle();
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it('does it without motion under reduced motion', () => {
    mockMedia({ reduce: true });
    render(<Harness />);
    select(3, 2);
    fireEvent.keyDown(cellAt(3, 2), { key: 'Home', ctrlKey: true });
    expect(scrollTo).toHaveBeenCalledWith({ left: 0, top: 0, behavior: 'auto' });
  });

  it('goes to the top from the first cell too, and leaves no skipped scroll behind', async () => {
    render(<Harness />);
    select(0, 0);
    await settle();
    fireEvent.keyDown(cellAt(0, 0), { key: 'Home', ctrlKey: true });
    expect(scrollTo).toHaveBeenCalledWith({ left: 0, top: 0, behavior: 'smooth' });
    scrollIntoView.mockClear();
    fireEvent.keyDown(cellAt(0, 0), { key: 'F2' });
    await settle();
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it('keeps the key for the text while a cell is open for typing', () => {
    render(<Harness />);
    act(() => duration().focus());
    fireEvent.doubleClick(duration().closest('td')!);
    act(() => duration().focus());
    expect(duration().closest('td')).toHaveAttribute('data-editing');
    scrollTo.mockClear();
    expect(fireEvent.keyDown(duration(), { key: 'Home', ctrlKey: true })).toBe(true);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(cellAt(0, 0)).not.toHaveAttribute('data-selected');
  });
});
