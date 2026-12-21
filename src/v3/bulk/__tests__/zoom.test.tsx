/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { Harness, clearMedia } from '../__fixtures__/harness';

configure({ asyncUtilTimeout: 4000 });

jest.mock('@/v3/editor/styles', () => ({}));

/** A screen 600 wide and a table 1500 wide at 100%: the whole table fits at 40%. Activity is 220 wide. */
const WRAP = 600;
const TABLE = 1500;
const ACTIVITY = 220;
const FIT = WRAP / TABLE;
const VIEWER = fixturePlan({ canEdit: false });
const css = fs.readFileSync(path.join(__dirname, '../bulk.css'), 'utf8');

const table = () => screen.getByRole('table', { name: 'Bulk edit grid' });
const wrap = () => document.querySelector('.v3-bk-wrap') as HTMLElement;
const scale = () => Number(table().style.zoom || '1');
const bar = () => document.querySelector('.v3-wsbar') as HTMLElement;
const zoomPill = () => screen.queryByRole('button', { name: /^Zoom \d+%\. Reset to 100%$/ });
const pinPill = () => screen.queryByRole('button', { name: 'Pin Activity' });
const toggle = () => screen.getByRole('button', { name: 'Pin the Activity column' });

/** Ctrl+scroll over the table: what a mouse and a trackpad pinch both send. Returns whether it was left alone. */
const wheel = (deltaY: number, init: Record<string, unknown> = {}) => fireEvent.wheel(wrap(), { ctrlKey: true, deltaY, clientX: 0, clientY: 0, ...init });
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
    return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: 0, width, height: 0, toJSON: () => ({}) } as DOMRect;
  });
}

beforeEach(() => {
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
      Object.assign(event, { scale: scaleBy, clientX: 0, clientY: 0 });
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

  it('keeps the point under the pointer under it', () => {
    render(<Harness />);
    wrap().scrollLeft = 100;
    wheel(-25, { clientX: 300 });
    const next = scale();
    // 100 scrolled and the pointer 300 in: that point of the table is at (100 + 300) * next after.
    expect(wrap().scrollLeft).toBeCloseTo((400 * next) - 300, 6);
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
    fireEvent.click(within(screen.getByRole('group', { name: 'Workspace layout' })).getByRole('button', { name: /Table/ }));
    const grid = screen.getByRole('table', { name: 'Runsheet table' });
    wheel(-20);
    expect(Number(grid.style.zoom)).toBeCloseTo(Math.exp(0.2), 6);
    expect(zoomPill()).toBeInTheDocument();
  });
});

describe('Z2 the header row stays pinned at every scale', () => {
  const rule = (selector: string) => {
    const at = css.indexOf(selector + ' {');
    if (at < 0) throw new Error('no rule ' + selector);
    return css.slice(at, css.indexOf('}', at));
  };

  it('is sticky at the top of the frame, and the zoom is on the table that holds it, not on the header', () => {
    expect(rule('.v3 .v3-bk-grid thead th')).toMatch(/position: sticky;\s*top: 0;/);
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
    fireEvent.click(within(screen.getByRole('group', { name: 'Workspace layout' })).getByRole('button', { name: /Table/ }));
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
    const layout = screen.getByRole('group', { name: 'Workspace layout' });
    fireEvent.click(within(layout).getByRole('button', { name: 'Timeline' }));
    expect(screen.queryByRole('table', { name: 'Bulk edit grid' })).not.toBeInTheDocument();
    // The pill is the table's: nothing of it is left in the bar over the Timeline.
    expect(zoomPill()).not.toBeInTheDocument();
    fireEvent.click(within(layout).getByRole('button', { name: 'Bulk edit' }));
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
