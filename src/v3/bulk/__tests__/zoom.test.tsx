/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { Harness, clearMedia } from '../__fixtures__/harness';
import { R7Screen, type R7Scene } from '../fixtures/r7Screens';

configure({ asyncUtilTimeout: 4000 });

jest.mock('@/v3/editor/styles', () => ({}));
// The scenes put the real workspace and grid where the app's screen would be.
jest.mock('@/v3/live-edit/fixtures/screens', () => ({
  R6Screen: () => {
    const { Harness: Workspace } = jest.requireActual('../__fixtures__/harness') as typeof import('../__fixtures__/harness');
    return <Workspace />;
  },
}));

/** A screen 600 wide and a table 1500 wide at 100%: the whole table fits at 40%. Activity is 220 wide. */
const WRAP = 600;
const TABLE = 1500;
const ACTIVITY = 220;
const FIT = WRAP / TABLE;
/** Where the frame sits on the screen, and where a cell of the table sits sideways. */
const ORIGIN = { left: 240, top: 117 };
let cellLeft = 0;
const VIEWER = fixturePlan({ canEdit: false });
const css = fs.readFileSync(path.join(__dirname, '../bulk.css'), 'utf8');

const table = () => screen.getByRole('table', { name: 'Table grid' });
const wrap = () => document.querySelector('.v3-bk-wrap') as HTMLElement;
const scale = () => Number(table().style.zoom || '1');
const bar = () => document.querySelector('.v3-wsbar') as HTMLElement;
const zoomPill = () => screen.queryByRole('button', { name: /^Zoom \d+%\. Reset to 100%$/ });
const pinPill = () => screen.queryByRole('button', { name: 'Pin Activity' });
const toggle = () => screen.getByRole('button', { name: 'Pin the Activity column' });

/** Ctrl+scroll over the table: what a mouse and a trackpad pinch both send. Returns whether it was left alone. */
const wheel = (deltaY: number, init: Record<string, unknown> = {}) => fireEvent.wheel(wrap(), { ctrlKey: true, deltaY, clientX: ORIGIN.left, clientY: ORIGIN.top, ...init });
/** Ctrl+scroll steps until the scale stops changing at an end of its range. */
function zoomAll(deltaY: number) {
  for (let i = 0; i < 40; i++) wheel(deltaY);
}

function touch(type: 'touchstart' | 'touchmove' | 'touchend', points: Array<[number, number]>, target: Element = wrap()) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'touches', { value: points.map(([clientX, clientY]) => ({ clientX, clientY, target })) });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

/** What a browser measures, which jsdom does not: the frame, the table at its own size, and Activity at the table's scale. */
function layout() {
  jest.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return this.classList.contains('v3-bk-wrap') ? WRAP : 0;
  });
  jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'TABLE' ? TABLE : this.tagName === 'TH' ? ACTIVITY : 0;
  });
  jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const zoom = Number((this.closest('table') as HTMLElement | null)?.style.zoom || '1');
    const width = this.tagName === 'TH' ? ACTIVITY * zoom : 0;
    const { left, top } = this.classList.contains('v3-bk-wrap') ? ORIGIN : { left: this.tagName === 'TD' ? cellLeft : 0, top: 0 };
    return { x: left, y: top, left, top, right: left + width, bottom: top, width, height: 0, toJSON: () => ({}) } as DOMRect;
  });
}

beforeEach(() => {
  cellLeft = 0;
  (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo = jest.fn();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  layout();
});
afterEach(() => {
  clearMedia();
  delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
  jest.restoreAllMocks();
});

describe('Z1 zoom scales only the table', () => {
  it('scales with Ctrl+scroll, and nothing outside the table', () => {
    render(<Harness />);
    expect(scale()).toBe(1);
    wheel(-20);
    expect(scale()).toBeCloseTo(Math.exp(0.2), 6);
    // Only the table carries a size: nav, header, tools and the bottom bar never scale.
    expect([...document.querySelectorAll<HTMLElement>('*')].filter((el) => el.style.zoom)).toEqual([table()]);
  });

  it('is Ctrl+scroll only: a plain scroll is the browser\'s, Ctrl+scroll is the table\'s', () => {
    render(<Harness />);
    expect(wheel(-20, { ctrlKey: false })).toBe(true);
    expect(scale()).toBe(1);
    expect(wheel(-20)).toBe(false);
  });

  it('goes from the whole table fitting to 200%, and no further', () => {
    render(<Harness />);
    zoomAll(-25);
    expect(scale()).toBe(2);
    zoomAll(25);
    expect(scale()).toBeCloseTo(FIT, 6);
  });

  it('scales by two fingers moving apart or together, and a pinch scrolls nothing under them', () => {
    render(<Harness />);
    const cell = table().querySelector('td') as HTMLElement;
    touch('touchstart', [[100, 100], [200, 100]], cell);
    expect(wrap()).toHaveAttribute('data-pinch');
    const out = touch('touchmove', [[50, 100], [250, 100]], cell);
    expect(out.defaultPrevented).toBe(true);
    expect(scale()).toBe(2);
    touch('touchmove', [[75, 100], [225, 100]], cell);
    expect(scale()).toBe(1.5);
    touch('touchmove', [[90, 100], [110, 100]], cell);
    expect(scale()).toBeCloseTo(FIT, 6);
    touch('touchend', [[90, 100]], cell);
    expect(wrap()).not.toHaveAttribute('data-pinch');
    // One finger is a scroll again.
    const one = touch('touchmove', [[10, 100]], cell);
    expect(one.defaultPrevented).toBe(false);
    expect(scale()).toBeCloseTo(FIT, 6);
  });

  it('does not take a second finger that is not on the table as a pinch', () => {
    render(<Harness />);
    const outside = document.body;
    const event = new Event('touchstart', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'touches', { value: [{ clientX: 100, clientY: 100, target: wrap() }, { clientX: 200, clientY: 100, target: outside }] });
    act(() => {
      wrap().dispatchEvent(event);
    });
    expect(wrap()).not.toHaveAttribute('data-pinch');
    touch('touchmove', [[0, 100], [400, 100]]);
    expect(scale()).toBe(1);
  });

  it('scales with Safari\'s trackpad pinch, which is a gesture and not a wheel', () => {
    render(<Harness />);
    const gesture = (type: string, scaleBy: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { scale: scaleBy, clientX: ORIGIN.left, clientY: ORIGIN.top });
      act(() => {
        wrap().dispatchEvent(event);
      });
      return event;
    };
    gesture('gesturestart', 1);
    expect(gesture('gesturechange', 1.5).defaultPrevented).toBe(true);
    expect(scale()).toBe(1.5);
    gesture('gestureend', 1);
    gesture('gesturechange', 2);
    expect(scale()).toBe(1.5);
  });

  it('keeps the point under the pointer under it, on both axes, zooming in and out', () => {
    render(<Harness />);
    wrap().scrollLeft = 100;
    wrap().scrollTop = 50;
    // The pointer is 300 in and 300 down from the frame's own corner, which is not the screen's.
    wheel(-25, { clientX: ORIGIN.left + 300, clientY: ORIGIN.top + 300 });
    const next = scale();
    expect(next).toBeCloseTo(Math.exp(0.25), 6);
    expect(wrap().scrollLeft).toBeCloseTo((100 + 300) * next - 300, 6);
    expect(wrap().scrollTop).toBeCloseTo((50 + 300) * next - 300, 6);
    wheel(25, { clientX: ORIGIN.left + 300, clientY: ORIGIN.top + 300 });
    expect(scale()).toBeCloseTo(1, 6);
    expect(wrap().scrollLeft).toBeCloseTo(100, 6);
    expect(wrap().scrollTop).toBeCloseTo(50, 6);
  });

  it('holds the middle of two fingers where it is', () => {
    render(<Harness />);
    wrap().scrollLeft = 100;
    wrap().scrollTop = 50;
    const cell = table().querySelector('td') as HTMLElement;
    const y = ORIGIN.top + 300;
    touch('touchstart', [[ORIGIN.left + 200, y], [ORIGIN.left + 400, y]], cell);
    touch('touchmove', [[ORIGIN.left + 100, y], [ORIGIN.left + 500, y]], cell);
    expect(scale()).toBe(2);
    expect(wrap().scrollLeft).toBeCloseTo((100 + 300) * 2 - 300, 6);
    expect(wrap().scrollTop).toBeCloseTo((50 + 300) * 2 - 300, 6);
  });

  it('does not move the scroll while it measures the table at 100%', () => {
    render(<Harness />);
    zoomAll(-25);
    expect(scale()).toBe(2);
    const frame = wrap();
    frame.scrollLeft = 700;
    frame.scrollTop = 250;
    // At 100% the table is smaller, so a browser clamps the scroll while the table is measured.
    jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.tagName !== 'TABLE') return this.tagName === 'TH' ? ACTIVITY : 0;
      if (!this.style.zoom) {
        frame.scrollLeft = Math.min(frame.scrollLeft, 100);
        frame.scrollTop = Math.min(frame.scrollTop, 50);
      }
      return TABLE;
    });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(scale()).toBe(2);
    expect(frame.scrollLeft).toBe(700);
    expect(frame.scrollTop).toBe(250);
  });

  it('leaves 100% on a pinch that starts with steps smaller than the snap to 100%', () => {
    render(<Harness />);
    for (let i = 0; i < 20; i++) wheel(-0.3);
    expect(scale()).toBeGreaterThan(1.05);
    // A step back from the end of the range starts from the end.
    zoomAll(-25);
    expect(scale()).toBe(2);
    wheel(25);
    expect(scale()).toBeCloseTo(2 * Math.exp(-0.25), 6);
  });

  it('does not apply a gesture a second time while two fingers are down', () => {
    render(<Harness />);
    const cell = table().querySelector('td') as HTMLElement;
    touch('touchstart', [[100, 100], [200, 100]], cell);
    for (const [type, scaleBy] of [['gesturestart', 1], ['gesturechange', 1.5]] as const) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { scale: scaleBy, clientX: 0, clientY: 0 });
      act(() => {
        cell.dispatchEvent(event);
      });
    }
    expect(scale()).toBe(1);
    touch('touchmove', [[50, 100], [250, 100]], cell);
    expect(scale()).toBe(2);
  });

  it('ends a pinch that the browser cancels, and never starts one for a third finger', () => {
    render(<Harness />);
    const cell = table().querySelector('td') as HTMLElement;
    touch('touchstart', [[100, 100], [200, 100]], cell);
    expect(wrap()).toHaveAttribute('data-pinch');
    touch('touchstart', [[100, 100], [200, 100], [300, 100]], cell);
    expect(wrap()).not.toHaveAttribute('data-pinch');
    touch('touchstart', [[100, 100], [200, 100]], cell);
    const cancel = new Event('touchcancel', { bubbles: true });
    Object.defineProperty(cancel, 'touches', { value: [] });
    act(() => {
      cell.dispatchEvent(cancel);
    });
    expect(wrap()).not.toHaveAttribute('data-pinch');
    touch('touchmove', [[0, 100], [400, 100]], cell);
    expect(scale()).toBe(1);
  });

  it('lets go of the frame when the grid goes away in the middle of a pinch', () => {
    const { unmount } = render(<Harness />);
    const frame = wrap();
    const grid = table();
    touch('touchstart', [[100, 100], [200, 100]], grid.querySelector('td') as HTMLElement);
    expect(frame).toHaveAttribute('data-pinch');
    unmount();
    expect(frame).not.toHaveAttribute('data-pinch');
    fireEvent.wheel(frame, { ctrlKey: true, deltaY: -25 });
    expect(grid.style.zoom).toBeFalsy();
  });

  it('brings a table that no longer fits back to the fit when the screen gets narrower', () => {
    render(<Harness />);
    zoomAll(25);
    expect(scale()).toBeCloseTo(FIT, 6);
    // A screen 900 wide fits the table at 60%: 40% is smaller than the fit.
    jest.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
      return this.classList.contains('v3-bk-wrap') ? 900 : 0;
    });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(scale()).toBeCloseTo(0.6, 6);
  });

  it('works for view-only people', () => {
    render(<Harness plan={VIEWER} initial={{}} />);
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
    const grid = screen.getByRole('table', { name: 'Runsheet table' });
    wheel(-20);
    expect(Number(grid.style.zoom)).toBeCloseTo(Math.exp(0.2), 6);
    expect(zoomPill()).toBeInTheDocument();
  });
});

describe('a table that starts below the header in its own scroller (issue 520)', () => {
  /** The header 120, Key roles 80 and the position bar 8, or 1 once every column fits. */
  const HEADER = 120;
  const ROLES = 80;
  const bar = () => (document.querySelector('.v3-bk')!.hasAttribute('data-fits') ? 1 : 8);
  const above = () => HEADER + ROLES + bar();

  beforeEach(() => {
    jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('v3-bk-top')) return bar();
      if (!this.classList.contains('v3-bk-lead')) return 0;
      return this.classList.contains('v3-bk-lead-head') ? HEADER : ROLES;
    });
  });

  it.each([
    ['at rest', 0, 300],
    ['scrolled', 900, 300],
  ])('keeps the point of the table under the pointer %s, from 100% to 200% and back', (_, from, down) => {
    render(<Harness />);
    wrap().scrollTop = from;
    const start = above();
    const point = from + down - start;
    wheel(-25, { clientX: ORIGIN.left + 300, clientY: ORIGIN.top + down });
    const next = scale();
    expect(wrap().scrollTop).toBeCloseTo(above() + point * next - down, 6);
    wheel(25, { clientX: ORIGIN.left + 300, clientY: ORIGIN.top + down });
    expect(wrap().scrollTop).toBeCloseTo(from, 6);
  });

  it('tells the headings the scale, so they stick right under what is outside the table', () => {
    render(<Harness />);
    zoomAll(-25);
    expect(table().style.getPropertyValue('--v3-bk-inv')).toBe('0.5');
    wheel(25);
    expect(Number(table().style.getPropertyValue('--v3-bk-inv'))).toBeCloseTo(1 / scale(), 6);
  });

  it('leaves a header that still shows where it is when the scale changes without a pointer', () => {
    render(<Harness />);
    zoomAll(-25);
    wrap().scrollTop = 50;
    fireEvent.click(zoomPill()!);
    expect(scale()).toBe(1);
    expect(wrap().scrollTop).toBeCloseTo(50, 6);
    // Scrolled past the header, the table's top row stays at the top.
    zoomAll(-25);
    wrap().scrollTop = above() + 400;
    fireEvent.click(zoomPill()!);
    expect(wrap().scrollTop).toBeCloseTo(above() + 200, 6);
  });

  it('does not zoom from a Ctrl+scroll, a pinch or a gesture over the header, which the browser keeps', () => {
    render(<Harness />);
    const header = document.querySelector('.v3-bk-lead-head header') as HTMLElement;
    expect(fireEvent.wheel(header, { ctrlKey: true, deltaY: -25 })).toBe(true);
    touch('touchstart', [[100, 100], [200, 100]], header);
    expect(wrap()).not.toHaveAttribute('data-pinch');
    expect(touch('touchmove', [[50, 100], [250, 100]], header).defaultPrevented).toBe(false);
    for (const type of ['gesturestart', 'gesturechange']) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { scale: 1.5, clientX: 0, clientY: 0 });
      act(() => {
        header.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(false);
    }
    expect(scale()).toBe(1);
  });
});

describe('Z2 the header row stays pinned at every scale', () => {
  const rule = (selector: string) => {
    const at = css.indexOf(selector + ' {');
    if (at < 0) throw new Error('no rule ' + selector);
    return css.slice(at, css.indexOf('}', at));
  };

  it('is sticky at the top of the frame, and the zoom is on the table that holds it, not on the header', () => {
    // Issue 520: the position bar is at the top of the frame, under the notice strip if there is one, and the headings
    // stick right under it.
    expect(css).toMatch(/\.v3 \.v3-bk-top \{\s*top: var\(--v3-bk-notice\);[^}]*height: var\(--v3-bk-pos-h\);/);
    expect(rule('.v3 .v3-bk-grid thead th')).toMatch(/position: sticky;[^;]*top: calc\(\(var\(--v3-bk-notice\) \+ var\(--v3-bk-pos-h\)\) \* var\(--v3-bk-inv, 1\)\);/);
    render(<Harness />);
    zoomAll(-25);
    expect(scale()).toBe(2);
    const head = table().querySelector('thead') as HTMLElement;
    expect(table()).toContainElement(head);
    expect(head.getAttribute('style')).toBeNull();
    for (const th of head.querySelectorAll<HTMLElement>('th')) expect(th.getAttribute('style')).toBeNull();
  });

  it('stays sticky with Activity unpinned', () => {
    // Only Activity's sideways pin is taken off: its header cell keeps the sticky top, on the same layer as the others.
    expect(rule('.v3 .v3-bk-grid[data-free] .v3-bk-sticky')).toMatch(/left: auto;/);
    expect(css).not.toMatch(/\[data-free\] thead[^{]*\{[^}]*position: relative/);
    expect(rule('.v3 .v3-bk-grid[data-free] thead .v3-bk-sticky')).toMatch(/z-index: 2;/);
  });
});

describe('Z3 Activity stays pinned unless its pin is off', () => {

  it('has the toggle in the Activity header, on by default, at 100%', () => {
    render(<Harness />);
    const activity = within(table()).getAllByRole('columnheader')[0];
    expect(activity).toHaveAttribute('data-key', 'ACTIVITYTITLE');
    expect(within(activity).getByRole('button', { name: 'Pin the Activity column' })).toBe(toggle());
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(scale()).toBe(1);
    expect(table()).not.toHaveAttribute('data-free');
    // Only the Activity header has one.
    expect(table().querySelectorAll('.v3-bk-pin')).toHaveLength(1);
    expect(css).toMatch(/\.v3-bk-grid \.v3-bk-sticky \{[^}]*position: sticky;[^}]*left: 0;/);
  });

  it('stays pinned at every scale until it is turned off', () => {
    render(<Harness />);
    for (const deltaY of [-25, 25]) {
      zoomAll(deltaY);
      expect(table()).not.toHaveAttribute('data-free');
      expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    }
  });

  it('lets Activity scroll away with the other columns once turned off, and pins it again', () => {
    render(<Harness />);
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
    expect(table()).toHaveAttribute('data-free');
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(table()).not.toHaveAttribute('data-free');
  });

  it('works for view-only people', () => {
    render(<Harness plan={VIEWER} initial={{}} />);
    fireEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: /Table/ }));
    const grid = screen.getByRole('table', { name: 'Runsheet table' });
    fireEvent.click(screen.getByRole('button', { name: 'Pin the Activity column' }));
    expect(grid).toHaveAttribute('data-free');
  });
});

describe('Z4 the pin toggle keeps its size, and Pin Activity comes back when Activity is away', () => {

  it('keeps its 100% size zoomed in, and shrinks with the table below 100%', () => {
    render(<Harness />);
    const size = () => table().style.getPropertyValue('--v3-bk-pin-zoom');
    expect(css).toMatch(/\.v3-bk-pin \{[^}]*zoom: var\(--v3-bk-pin-zoom, 1\);/);
    zoomAll(-25);
    // The table is at 2: the toggle is at 1/2 of that, so 100% on screen.
    expect(size()).toBe('0.5');
    wheel(25);
    expect(Number(size())).toBeCloseTo(1 / scale(), 6);
    zoomAll(25);
    // Below 100% it is the table's size, which is the table's zoom itself.
    expect(scale()).toBeCloseTo(FIT, 6);
    expect(size()).toBe('1');
  });

  it('shows Pin Activity beside the zoom pill only with the pin off and Activity scrolled out of view', () => {
    render(<Harness />);
    wheel(-20);
    const scrollTo = (left: number) => {
      wrap().scrollLeft = left;
      fireEvent.scroll(wrap());
    };
    // Pinned: Activity is never out of view, however far it is scrolled.
    scrollTo(2000);
    expect(pinPill()).not.toBeInTheDocument();
    fireEvent.click(toggle());
    // Off, and Activity (220 wide, at 122% that is 269) still in view.
    scrollTo(100);
    expect(pinPill()).not.toBeInTheDocument();
    scrollTo(2000);
    expect(pinPill()).toBeInTheDocument();
    expect(zoomPill()).toBeInTheDocument();
    // Beside the zoom pill, in the workspace bar, outside the table.
    expect(bar()).toContainElement(pinPill());
    expect(bar()).toContainElement(zoomPill());
    expect(table()).not.toContainElement(pinPill());
    expect(pinPill()!.nextElementSibling).toBe(zoomPill());
    fireEvent.click(pinPill()!);
    expect(pinPill()).not.toBeInTheDocument();
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(table()).not.toHaveAttribute('data-free');
  });

  it('shows Pin Activity at 100% too, where there is no zoom pill', () => {
    render(<Harness />);
    fireEvent.click(toggle());
    wrap().scrollLeft = 2000;
    fireEvent.scroll(wrap());
    expect(pinPill()).toBeInTheDocument();
    expect(zoomPill()).not.toBeInTheDocument();
  });

  it('takes Pin Activity away when Activity is scrolled back into view', () => {
    render(<Harness />);
    fireEvent.click(toggle());
    wrap().scrollLeft = 2000;
    fireEvent.scroll(wrap());
    expect(pinPill()).toBeInTheDocument();
    wrap().scrollLeft = 0;
    fireEvent.scroll(wrap());
    expect(pinPill()).not.toBeInTheDocument();
  });
});

describe('Z4 Pin Activity reads where Activity really is', () => {
  it('shows when the pin is turned off with Activity already scrolled past, without another scroll', () => {
    render(<Harness />);
    wrap().scrollLeft = 2000;
    fireEvent.scroll(wrap());
    expect(pinPill()).not.toBeInTheDocument();
    fireEvent.click(toggle());
    expect(pinPill()).toBeInTheDocument();
  });

  it('reads the frame again on coming back to Bulk edit, not what it held when it was left', () => {
    render(<Harness />);
    fireEvent.click(toggle());
    wrap().scrollLeft = 2000;
    fireEvent.scroll(wrap());
    expect(pinPill()).toBeInTheDocument();
    const layout = () => within(screen.getByRole('group', { name: 'View' }));
    fireEvent.click(layout().getByRole('button', { name: 'Cards' }));
    fireEvent.click(layout().getByRole('button', { name: 'Table' }));
    // A new frame starts at the left: Activity is in view.
    expect(table()).toHaveAttribute('data-free');
    expect(pinPill()).not.toBeInTheDocument();
  });

  it('does not take the focus out of a cell being edited when pressed', () => {
    render(<Harness />);
    expect(fireEvent.mouseDown(toggle())).toBe(false);
  });
});

describe('Zoom reaches what already reads the table\'s size', () => {
  const choose = (team: string) => {
    fireEvent.click(screen.getByRole('button', { name: /^View: / }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: team }));
  };
  const scrollTo = () => HTMLElement.prototype.scrollTo as unknown as jest.Mock;

  it('brings a chosen team column next to Activity at the scale the table has', () => {
    Object.defineProperty(HTMLTableCellElement.prototype, 'offsetLeft', {
      configurable: true,
      get(this: HTMLElement) {
        return { LIGHTING: 1016 }[this.getAttribute('data-key') ?? ''] ?? 0;
      },
    });
    try {
      render(<Harness />);
      zoomAll(-25);
      choose('Lighting');
      // The column is at 1016 of the table and Activity is 220 wide, both at twice the size.
      expect(scrollTo()).toHaveBeenLastCalledWith({ left: 1016 * 2 - ACTIVITY * 2, behavior: 'smooth' });
    } finally {
      delete (HTMLTableCellElement.prototype as { offsetLeft?: unknown }).offsetLeft;
    }
  });

  it('steps Show more columns by what is left beside Activity at the scale the table has', () => {
    render(<Harness />);
    zoomAll(-25);
    fireEvent.click(screen.getByRole('button', { name: 'Show more columns' }));
    // (600 - 440) * 0.8 is under the 160 least; at 100% Activity would leave 304.
    expect(scrollTo()).toHaveBeenLastCalledWith({ left: 160, behavior: 'smooth' });
  });

  describe('a selected cell kept clear of Activity', () => {
    const select = async (left = 100) => {
      Element.prototype.scrollIntoView = jest.fn();
      cellLeft = left;
      wrap().scrollLeft = 500;
      const cell = table().querySelector('td[data-cell]') as HTMLElement;
      act(() => cell.focus());
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
      });
    };
    afterEach(() => {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });

    it('is moved out from under Activity flush against it, which covers 440 of the screen at 200%', async () => {
      render(<Harness />);
      zoomAll(-25);
      await select();
      // Activity ends at 440, the cell starts at 100: 440 - 100 further left so it sits flush beside Activity.
      expect(wrap().scrollLeft).toBe(500 - 340);
    });

    it('stays put when already flush against the pinned Activity column', async () => {
      render(<Harness />);
      zoomAll(-25);
      await select(440);
      expect(wrap().scrollLeft).toBe(500);
    });

    it('is left where it is once Activity is not pinned, since Activity covers nothing', async () => {
      render(<Harness />);
      zoomAll(-25);
      fireEvent.click(toggle());
      await select();
      expect(wrap().scrollLeft).toBe(500);
    });
  });
});

describe('Z5 no standing zoom control, a percentage pill off 100%', () => {
  it('has no zoom control at 100%', () => {
    render(<Harness />);
    expect(screen.queryByRole('button', { name: /zoom/i })).not.toBeInTheDocument();
    expect(bar().textContent).not.toMatch(/%/);
  });

  it('shows the percentage once the table is not at 100%, in the workspace bar, and a tap goes back to 100%', () => {
    render(<Harness />);
    wheel(100 * Math.log(1 / 0.8));
    expect(scale()).toBeCloseTo(0.8, 4);
    expect(zoomPill()).toHaveTextContent('80%');
    expect(bar()).toContainElement(zoomPill());
    expect(table()).not.toContainElement(zoomPill());
    fireEvent.click(zoomPill()!);
    expect(scale()).toBe(1);
    expect(table().style.zoom).toBeFalsy();
    expect(zoomPill()).not.toBeInTheDocument();
  });

  it('is at 100%, with no pill, within a hair of it', () => {
    render(<Harness />);
    wheel(-0.3);
    expect(scale()).toBe(1);
    expect(table().style.zoom).toBeFalsy();
    expect(zoomPill()).not.toBeInTheDocument();
  });

  it('leaves the Aa text size alone: it is not what zoom changes', () => {
    render(<Harness />);
    const size = document.documentElement.getAttribute('data-tc-size');
    const style = document.documentElement.getAttribute('style');
    zoomAll(-25);
    zoomAll(25);
    expect(document.documentElement.getAttribute('data-tc-size')).toBe(size);
    expect(document.documentElement.getAttribute('style')).toBe(style);
  });
});

describe('Z6 zoom and the pin last for the visit and reset on leaving the runsheet', () => {
  it('keeps both across Timeline and Bulk edit', () => {
    render(<Harness />);
    wheel(-20);
    fireEvent.click(toggle());
    const layout = () => within(screen.getByRole('group', { name: 'View' }));
    fireEvent.click(layout().getByRole('button', { name: 'Cards' }));
    expect(screen.queryByRole('table', { name: 'Table grid' })).not.toBeInTheDocument();
    // The pill is the table's: nothing of it is left in the bar over the Timeline.
    expect(zoomPill()).not.toBeInTheDocument();
    fireEvent.click(layout().getByRole('button', { name: 'Table' }));
    expect(scale()).toBeCloseTo(Math.exp(0.2), 6);
    expect(zoomPill()).toBeInTheDocument();
    expect(table()).toHaveAttribute('data-free');
    expect(toggle()).toHaveAttribute('aria-pressed', 'false');
  });

  it('starts at 100% and pinned in the next visit', () => {
    const first = render(<Harness />);
    wheel(-20);
    fireEvent.click(toggle());
    first.unmount();
    render(<Harness />);
    expect(scale()).toBe(1);
    expect(zoomPill()).not.toBeInTheDocument();
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(table()).not.toHaveAttribute('data-free');
  });
});

describe('the zoom scenes drive the grid as a person does', () => {
  const scene = (name: R7Scene) => render(<R7Screen scene={name} />);

  it('200% zoom: the table at 200%, Activity pinned and scrolled past', async () => {
    scene('200-zoom');
    await waitFor(() => expect(scale()).toBe(2));
    await waitFor(() => expect(wrap().scrollLeft).toBe(ACTIVITY * 2));
    expect(zoomPill()).toHaveTextContent('200%');
    expect(toggle()).toHaveAttribute('aria-pressed', 'true');
    expect(pinPill()).not.toBeInTheDocument();
  });

  it('200% zoom unpinned: the pin off, and Pin Activity beside the zoom pill', async () => {
    scene('200-zoom-unpinned');
    await waitFor(() => expect(toggle()).toHaveAttribute('aria-pressed', 'false'));
    await waitFor(() => expect(wrap().scrollLeft).toBe(ACTIVITY * 2));
    // A browser says so when the scene scrolls the frame; jsdom does not.
    fireEvent.scroll(wrap());
    expect(pinPill()).toBeInTheDocument();
    expect(scale()).toBe(2);
    expect(zoomPill()).toHaveTextContent('200%');
  });

  it('Fit whole table: the scale at which the table fits the frame', async () => {
    scene('fit-whole-table');
    await waitFor(() => expect(scale()).toBeCloseTo(FIT, 6));
    expect(zoomPill()).toHaveTextContent('40%');
  });

  it('Zoomed out: 80%, Activity pinned and scrolled past', async () => {
    jest.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
      return this.classList.contains('v3-bk-wrap') ? WRAP : 0;
    });
    scene('zoomed-out');
    await waitFor(() => expect(scale()).toBeCloseTo(0.8, 4));
    await waitFor(() => expect(wrap().scrollLeft).toBeCloseTo(ACTIVITY * 0.8, 3));
    expect(zoomPill()).toHaveTextContent('80%');
  });
});
