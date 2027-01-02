/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Harness, clearMedia } from '../__fixtures__/harness';

jest.mock('@/v3/editor/styles', () => ({}));

/*
 * Issue 520 (A5): more than the heading row sticks at the top of the table now. Everything that keeps something clear
 * of the top counts the notice strip, the position bar and the headings.
 */

const STRIP = 40;
const BAR = 8;
const HEAD = 44;
/** The frame's top is 0, so this is also where on the screen the cover ends. */
const COVER = STRIP + BAR + HEAD;

type Box = { top: number; bottom: number };
/** Where the cell being worked on is on the screen, with its editor. */
let cell: Box = { top: 300, bottom: 320 };
let panelHeight = 0;
/** Where the heading row is: at the top once it sticks, lower while the header above it still shows. */
let headAt = 0;
let wide = true;
const frames: FrameRequestCallback[] = [];

const wrap = () => document.querySelector('.v3-bk-wrap') as HTMLElement;
const grid = () => screen.getByRole('table', { name: 'Table grid' });
const duration = () => within(grid()).getByRole('textbox', { name: 'Duration, MC2' }) as HTMLInputElement;
const peopleCell = () => grid().querySelector('tbody tr[data-row] td.v3-bk-ppl') as HTMLElement;
/** One frame of the browser's, for what asks to run at the next one. */
const nextFrame = () => act(() => frames.splice(0).forEach((run) => run(0)));
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 80)));
/** The People or Song picker: there is one at a time. */
const picker = () => {
  const found = document.querySelectorAll<HTMLElement>('.v3-bk-people');
  expect(found).toHaveLength(1);
  return found[0];
};

beforeEach(() => {
  cell = { top: 300, bottom: 320 };
  panelHeight = 0;
  headAt = 0;
  wide = true;
  frames.length = 0;
  window.matchMedia = ((query: string) => ({
    matches: /min-width/.test(query) ? wide : false,
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
  })) as never;
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => frames.push(run));
  jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.matches('.v3-bk-people, .v3-bk-menu') ? panelHeight : 0;
  });
  jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const sticky = this.classList.contains('v3-bk-strip') ? STRIP : this.classList.contains('v3-bk-top') ? BAR : this.tagName === 'THEAD' || this.closest('thead') ? HEAD : null;
    const at: Box =
      sticky !== null
        ? { top: this.tagName === 'THEAD' || this.closest('thead') ? headAt : 0, bottom: (this.tagName === 'THEAD' || this.closest('thead') ? headAt : 0) + sticky }
        : this.classList.contains('v3-bk-wrap')
          ? { top: 0, bottom: 600 }
          : this.closest('tbody')
            ? cell
            : { top: 0, bottom: 0 };
    return { x: 0, y: at.top, left: 0, right: 0, width: 0, height: at.bottom - at.top, ...at, toJSON: () => ({}) } as DOMRect;
  });
});
afterEach(() => {
  clearMedia();
  jest.restoreAllMocks();
});

describe('what keeps clear of the top of the table counts all that sticks there (issue 520, A5)', () => {
  it('tells the cells\' scroll margin how much that is', () => {
    render(<Harness />);
    fireEvent.scroll(wrap());
    expect((document.querySelector('.v3-bk') as HTMLElement).style.getPropertyValue('--v3-bk-cover')).toBe(COVER + 'px');
  });

  it('changes no style on the table or on anything around it as it scrolls, and moves the shade alone (issue 520)', () => {
    jest.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => 600);
    jest.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(() => 1500);
    render(<Harness />);
    // The header still shows, so the headings ride up with the scroll.
    headAt = 540;
    fireEvent.scroll(wrap());
    const shade = () => document.querySelector<HTMLElement>('.v3-bk-shade')!;
    expect(shade().style.top).toBe(540 + HEAD + 'px');
    const around: HTMLElement[] = [];
    for (let el: HTMLElement | null = grid(); el; el = el.parentElement) around.push(el);
    expect(around).toContain(document.querySelector('.v3-bk'));
    expect(around).not.toContain(shade());
    const written = around.map((el) => jest.spyOn(el.style, 'setProperty'));
    const changes = new MutationObserver(() => undefined);
    for (const el of around) changes.observe(el, { attributes: true, attributeFilter: ['style'] });
    for (const top of [40, 80, 120]) {
      headAt = 540 - top;
      wrap().scrollTop = top;
      fireEvent.scroll(wrap());
    }
    expect(shade().style.top).toBe(540 - 120 + HEAD + 'px');
    for (const write of written) expect(write).not.toHaveBeenCalled();
    expect(changes.takeRecords()).toEqual([]);
    changes.disconnect();
  });

  it('keeps the line being typed below the strip, the bar and the headings', () => {
    render(<Harness />);
    const input = duration();
    act(() => input.focus());
    fireEvent.doubleClick(input.closest('td')!);
    expect(input.closest('td')).toHaveAttribute('data-editing');
    wrap().scrollTop = 300;
    // Under the heading row's own height, but behind what sticks.
    cell = { top: 60, bottom: 80 };
    fireEvent.input(input, { target: { value: '12' } });
    nextFrame();
    expect(wrap().scrollTop).toBe(300 + 60 - (COVER + 8));
  });

  it('brings the typed line above the bottom edge while the headings have not stuck yet', () => {
    render(<Harness />);
    const input = duration();
    act(() => input.focus());
    fireEvent.doubleClick(input.closest('td')!);
    wrap().scrollTop = 0;
    // The header still shows: the headings are low, right above the first row, and will ride up with it.
    headAt = 540;
    cell = { top: 590, bottom: 610 };
    fireEvent.input(input, { target: { value: '12' } });
    nextFrame();
    expect(wrap().scrollTop).toBe(610 - (600 - 8));
  });

  it('scrolls a dragged row up from just below what sticks, and not from lower', () => {
    render(<Harness />);
    const grip = () => grid().querySelector<HTMLElement>('tbody tr[data-row] .v3-bk-grip')!;
    const pointer = (type: string, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: y, button: 0 });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: 'mouse' }, isPrimary: { value: true } });
      act(() => {
        grip().dispatchEvent(event);
      });
    };
    wrap().scrollTop = 300;
    pointer('pointerdown', COVER + 39);
    nextFrame();
    expect(wrap().scrollTop).toBe(288);
    pointer('pointermove', COVER + 40);
    nextFrame();
    expect(wrap().scrollTop).toBe(288);
    pointer('pointerup', COVER + 40);
  });

  it.each([
    ['People', () => fireEvent.doubleClick(peopleCell())],
    [
      'Song',
      () => {
        fireEvent.contextMenu(grid().querySelector('tbody tr[data-row] th')!);
        fireEvent.click(within(screen.getByRole('group', { name: / cell and row actions for / })).getByRole('button', { name: 'Add song' }));
      },
    ],
  ])('opens the %s popover no higher than what sticks', async (_, openPicker) => {
    cell = { top: 100, bottom: 760 };
    panelHeight = 700;
    render(<Harness services={{ searchSongs: async () => [] }} />);
    openPicker();
    await waitFor(() => expect(picker().style.top).toBe(COVER + 'px'));
  });

  it.each([
    ['People', () => fireEvent.doubleClick(peopleCell())],
    [
      'Song',
      () => {
        fireEvent.contextMenu(grid().querySelector('tbody tr[data-row] th')!);
        fireEvent.click(within(screen.getByRole('group', { name: / cell and row actions for / })).getByRole('button', { name: 'Add song' }));
      },
    ],
  ])('never scrolls the cell under what sticks to clear the %s sheet', async (_, openPicker) => {
    wide = false;
    cell = { top: COVER + 28, bottom: 700 };
    panelHeight = 400;
    render(<Harness services={{ searchSongs: async () => [] }} />);
    wrap().scrollTop = 300;
    openPicker();
    await waitFor(() => picker());
    // The cell stays where the mock says, so every placing moves by the same 28, never by the 340 the sheet would ask.
    expect((wrap().scrollTop - 300) % 28).toBe(0);
    expect(wrap().scrollTop).toBeGreaterThan(300);
    expect(wrap().scrollTop).toBeLessThan(300 + 340);
  });

  it('keeps the cell menu below what sticks', async () => {
    cell = { top: 340, bottom: 740 };
    panelHeight = 300;
    render(<Harness />);
    fireEvent.contextMenu(grid().querySelector('tbody tr[data-row] td')!);
    await settle();
    // Above the cell it would start at 34, over the headings: it goes beside the cell instead, and up to end 8px
    // above the frame's foot at 600 (runsheet 756).
    expect((screen.getByRole('group', { name: / cell and row actions for / }) as HTMLElement).style.top).toBe('292px');
  });
});

describe('what keeps clear of the foot of the table (runsheet 756)', () => {
  it('holds the menu of a block above it too', async () => {
    cell = { top: 340, bottom: 740 };
    panelHeight = 300;
    render(<Harness />);
    const cells = grid().querySelectorAll<HTMLElement>('tbody tr[data-row] td');
    act(() => cells[0].focus());
    fireEvent.mouseDown(cells[1], { shiftKey: true, button: 0 });
    fireEvent.contextMenu(cells[0]);
    await settle();
    // The frame's foot is at 600: the menu ends 8px above it.
    expect((screen.getByRole('group', { name: /selected cells$/ }) as HTMLElement).style.top).toBe('292px');
  });
});
