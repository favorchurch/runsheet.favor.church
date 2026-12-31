/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Harness, clearMedia } from '../__fixtures__/harness';

jest.mock('@/v3/editor/styles', () => ({}));

/*
 * Issue 520 (S1, no jump): the notice strip sits in the table's scroller. When it appears, goes or changes height
 * while the table is scrolled, the rows stay where they are.
 */

/** The position bar and the heading row. */
const BAR = 8;
const HEAD = 44;
let stripHeight = 0;
let scrollHeight = 2000;
/** Where the open cell's box is on screen; the frame's top is 0. */
let box = { top: 300, bottom: 320 };
const observers: Array<{ run: () => void; targets: Element[] }> = [];

class FakeResizeObserver {
  private entry: (typeof observers)[number];
  constructor(run: () => void) {
    this.entry = { run, targets: [] };
    observers.push(this.entry);
  }
  observe(target: Element) {
    this.entry.targets.push(target);
  }
  unobserve() {}
  disconnect() {
    this.entry.targets = [];
  }
}

const wrap = () => document.querySelector('.v3-bk-wrap') as HTMLElement;
const notice = () => (document.querySelector('.v3-bk') as HTMLElement).style.getPropertyValue('--v3-bk-notice');
/** The strip takes a new height, and the browser says so. */
function strip(height: number) {
  stripHeight = height;
  const slot = document.querySelector('.v3-bk-strip') as HTMLElement;
  act(() => observers.filter((o) => o.targets.includes(slot)).forEach((o) => o.run()));
}
function scrollTo(top: number) {
  wrap().scrollTop = top;
  fireEvent.scroll(wrap());
}
const duration = () => within(screen.getByRole('table', { name: 'Table grid' })).getByRole('textbox', { name: 'Duration, MC2' }) as HTMLInputElement;

beforeEach(() => {
  stripHeight = 0;
  scrollHeight = 2000;
  box = { top: 300, bottom: 320 };
  observers.length = 0;
  (window as { ResizeObserver?: unknown }).ResizeObserver = FakeResizeObserver;
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('v3-bk-strip') ? stripHeight : 0;
  });
  jest.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => scrollHeight);
  jest.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => 600);
  jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const height = this.classList.contains('v3-bk-strip') ? stripHeight : this.classList.contains('v3-bk-top') ? BAR : this.tagName === 'THEAD' ? HEAD : 0;
    const at = this.classList.contains('v3-bk-wrap') ? { top: 0, bottom: 600 } : this.tagName === 'INPUT' || this.tagName === 'TD' ? box : { top: 0, bottom: height };
    return { x: 0, y: at.top, left: 0, right: 0, width: 0, height, ...at, toJSON: () => ({}) } as DOMRect;
  });
});
afterEach(() => {
  delete (window as { ResizeObserver?: unknown }).ResizeObserver;
  clearMedia();
  jest.restoreAllMocks();
});

describe('the notice strip in the table scroll (issue 520, S1 no jump)', () => {
  it('moves the headings down and leaves a table at the top where it is', () => {
    render(<Harness />);
    strip(40);
    expect(notice()).toBe('40px');
    expect(wrap().scrollTop).toBe(0);
  });

  it('keeps the rows where they are as it appears, grows and goes on a scrolled table', () => {
    render(<Harness />);
    scrollTo(300);
    strip(40);
    expect(wrap().scrollTop).toBe(340);
    fireEvent.scroll(wrap());
    strip(64);
    expect(wrap().scrollTop).toBe(364);
    fireEvent.scroll(wrap());
    strip(0);
    expect(wrap().scrollTop).toBe(300);
    expect(notice()).toBe('0px');
  });

  it('does not count twice what the browser already cut from the end of the scroll', () => {
    scrollHeight = 1000;
    render(<Harness />);
    strip(40);
    scrollTo(400);
    // The strip goes: the content is 40 shorter and the browser has moved the end up before anyone is told.
    scrollHeight = 960;
    wrap().scrollTop = 360;
    strip(0);
    expect(wrap().scrollTop).toBe(360);
  });

  const openDuration = () => {
    const input = duration();
    act(() => input.focus());
    fireEvent.keyDown(input.closest('td')!, { key: 'F2' });
    fireEvent.doubleClick(input.closest('td')!);
    expect(input.closest('td')).toHaveAttribute('data-editing');
  };

  it('keeps the line being typed in view when a taller strip would cover it', () => {
    render(<Harness />);
    openDuration();
    scrollTo(300);
    // Clear of the headings before (52), under them after (92).
    box = { top: 60, bottom: 80 };
    strip(40);
    // 40 for the strip, then back by what puts the line 8 under the headings.
    expect(wrap().scrollTop).toBe(340 + (60 - (92 + 8)));
  });

  it('does not bring back a line that was scrolled away, or one only selected', () => {
    render(<Harness />);
    openDuration();
    scrollTo(300);
    box = { top: -100, bottom: -80 };
    strip(40);
    expect(wrap().scrollTop).toBe(340);
    fireEvent.keyDown(duration(), { key: 'Escape' });
    scrollTo(300);
    box = { top: 60, bottom: 80 };
    strip(64);
    expect(wrap().scrollTop).toBe(324);
  });
});
