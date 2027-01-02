/**
 * @jest-environment jsdom
 *
 * A to Z beside both lists of Songs (issue 800), over the made-up server of the fixtures.
 */
import '@testing-library/jest-dom';
import { act, cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { letterOf } from '@/lib/v3/songs/letters';
import { fixtureArtists, fixturePage, fixturePageUsage, writtenLibrary } from '../fixtures/data';
import { windowOfWidth } from '../fixtures/width';
import { SongList } from '../SongList';
import { SongsScreen, type SongsLoaders } from '../SongsScreen';

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

const made = writtenLibrary();
const ROW = 60;
/** jsdom has no layout: each row is 60 px, from 100 down the page. */
const layOut = () =>
  jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.matches('.sg-letters ol')) return DOMRect.fromRect({ x: 346, y: 100, width: 44, height: 540 });
    const at = Array.from(document.querySelectorAll('[data-letter]')).indexOf(this);
    return DOMRect.fromRect({ y: 100 + at * ROW - window.scrollY, height: ROW });
  });
const scrollTo = (y: number) => Object.defineProperty(window, 'scrollY', { configurable: true, value: y });

function mount(search = '', over: Partial<SongsLoaders> = {}, online = true) {
  window.history.replaceState(window.history.state, '', '/songs' + search);
  const loaders = {
    page: jest.fn(async (query: Parameters<SongsLoaders['page']>[0]) => fixturePage(true, query, made)),
    artists: jest.fn(async (query: { find?: string; page?: number }) => fixtureArtists(query, made)),
    usage: async (ids: number[]) => fixturePageUsage(ids, made),
    ...over,
  };
  render(
    <div className="v3 v3-main">
      <SongsScreen loaders={loaders} online={online} />
    </div>,
  );
  return loaders;
}

const bar = () => screen.findByRole('navigation', { name: 'A to Z' });
const letter = (name: string) => document.querySelector<HTMLElement>(`.sg-letters [data-to="${name}"]`)!;
const marked = () => document.querySelector('.sg-letters [aria-current]')?.textContent;
const rowsOf = (name: string) => Array.from(document.querySelectorAll<HTMLElement>('[data-letter]')).filter((row) => row.dataset.letter === name);
const placeOf = (row: Element) => 100 + Array.from(document.querySelectorAll('[data-letter]')).indexOf(row) * ROW;
const page = () => new URLSearchParams(window.location.search).get('page');
const range = () => document.querySelector('.sg-pages-of')?.textContent;
const frame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));

if (!('DOMRect' in window)) {
  class Rect {
    constructor(public x = 0, public y = 0, public width = 0, public height = 0) {}
    static fromRect = ({ x = 0, y = 0, width = 0, height = 0 }: Partial<DOMRect>) => new Rect(x, y, width, height);
    get top() {
      return this.y;
    }
    get left() {
      return this.x;
    }
    get bottom() {
      return this.y + this.height;
    }
    get right() {
      return this.x + this.width;
    }
  }
  Object.defineProperty(window, 'DOMRect', { configurable: true, value: Rect });
  Object.defineProperty(globalThis, 'DOMRect', { configurable: true, value: Rect });
}

beforeEach(() => {
  window.history.pushState(null, '', '/songs');
  window.sessionStorage.clear();
  windowOfWidth(1440);
  scrollTo(0);
  window.scrollTo = jest.fn((_x: number, y: number) => scrollTo(y)) as unknown as typeof window.scrollTo;
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 9000 });
  layOut();
  jest.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
});
afterEach(() => {
  cleanup();
  scrollTo(0);
  Reflect.deleteProperty(document.documentElement, 'scrollHeight');
  jest.restoreAllMocks();
});

it.each(['', '?view=songwriters'])('goes to the first entry of a letter on the page: %p', async (search) => {
  mount(search);
  await bar();
  fireEvent.click(letter('B'));
  const first = rowsOf('B')[0];
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, placeOf(first));
  expect(marked()).toBe('B');
  expect(page()).toBeNull();
});

it.each(['', '?view=songwriters'])('goes to a letter on another page, as a page change: %p', async (search) => {
  mount(search);
  await bar();
  const last = search ? 'J' : 'Z';
  expect(rowsOf(last)).toHaveLength(0);
  fireEvent.click(letter(last));
  await waitFor(() => expect(rowsOf(last).length).toBeGreaterThan(0));
  expect(Number(page())).toBeGreaterThan(1);
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, placeOf(rowsOf(last)[0]));
  expect(marked()).toBe(last);
});

it('does nothing for a letter with no entry, and says so', async () => {
  const loaders = mount('?view=songwriters');
  await bar();
  expect(letter('X')).toHaveAttribute('aria-disabled', 'true');
  expect(letter('X')).toHaveAccessibleName('X: no songwriters');
  (window.scrollTo as jest.Mock).mockClear();
  fireEvent.click(letter('X'));
  expect(window.scrollTo).not.toHaveBeenCalled();
  expect(loaders.artists).toHaveBeenCalledTimes(1);
});

it('marks the letter of the first row in view as the list scrolls', async () => {
  mount();
  await bar();
  await frame();
  expect(marked()).toBe('A');
  const first = rowsOf('C')[0];
  scrollTo(placeOf(first) + 5);
  fireEvent.scroll(window);
  await frame();
  expect(marked()).toBe('C');
});

it('keeps the mark on a letter that cannot come to the top, until the next scroll', async () => {
  mount();
  await bar();
  (window.scrollTo as jest.Mock).mockImplementation(() => scrollTo(150));
  fireEvent.click(letter('C'));
  fireEvent.scroll(window);
  await frame();
  expect(marked()).toBe('C');
  scrollTo(100);
  fireEvent.scroll(window);
  await frame();
  expect(marked()).toBe('A');
});

it('follows Find, and is there for a list by title alone', async () => {
  mount('?find=trust');
  await bar();
  const shown = new Set(Array.from(document.querySelectorAll('.sg-tbl .sg-t'), (title) => letterOf(title.textContent!)));
  const open = Array.from(document.querySelectorAll('.sg-letters button:not([aria-disabled])'), (button) => button.textContent);
  expect(open).toEqual([...shown].sort());
  cleanup();
  for (const search of ['?sort=most', '?songwriter=Ana+Alcaraz']) {
    mount(search);
    await waitFor(() => expect(document.querySelector('.sg-t')).not.toBeNull());
    expect(screen.queryByRole('navigation', { name: 'A to Z' })).toBeNull();
    expect(document.querySelector('[data-letter], .sg-band-tr')).toBeNull();
    cleanup();
  }
});

it('without a connection goes to the letters of the page on screen alone', async () => {
  mount('?view=songwriters', {}, false);
  await bar();
  expect(letter('B')).not.toHaveAttribute('aria-disabled');
  expect(letter('J')).toHaveAttribute('aria-disabled', 'true');
});

it('goes to the letter asked for last, whatever comes after', async () => {
  let give: (() => void) | undefined;
  mount('', { page: (query) => (query.page === 1 ? Promise.resolve(fixturePage(true, query, made)) : new Promise((done) => (give = () => done(fixturePage(true, query, made))))) });
  await bar();
  fireEvent.click(letter('Z'));
  await waitFor(() => expect(give).toBeDefined());
  fireEvent.click(letter('B'));
  await waitFor(() => expect(page()).toBeNull());
  await act(async () => give!());
  await frame();
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, placeOf(rowsOf('B')[0]));
  expect(marked()).toBe('B');
  expect(range()).toBe('1–50 of 120');
});

it('marks what is on screen again when the page of a letter was not read, and goes there on Try again', async () => {
  let fail = true;
  mount('', { page: async (query) => (query.page !== 1 && fail ? { ok: false, error: 'No.' } : fixturePage(true, query, made)) });
  await bar();
  fireEvent.click(letter('Z'));
  const again = await screen.findByRole('button', { name: 'Try again' });
  expect(marked()).toBe('A');
  scrollTo(placeOf(rowsOf('C')[0]) + 5);
  fireEvent.scroll(window);
  await frame();
  expect(marked()).toBe('C');
  fail = false;
  fireEvent.click(again);
  await waitFor(() => expect(rowsOf('Z').length).toBeGreaterThan(0));
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, placeOf(rowsOf('Z')[0]));
  expect(marked()).toBe('Z');
});

it.each([true, false])('leaves no row behind when a letter came twice, narrow: %p', (narrow) => {
  const list = (...titles: string[]) => (
    <SongList
      songs={titles.map((title) => ({ id: title.charCodeAt(0) * 100 + title.length, title, themes: [], archived: false }))}
      usage={{}}
      selected={null}
      sort="az"
      onSort={jest.fn()}
      onOpen={jest.fn()}
      canEdit
      narrow={narrow}
      letters
      bands
      year={2027}
    />
  );
  const complaints = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const titles = () => Array.from(document.querySelectorAll<HTMLElement>('[data-song-id]'), (el) => el.textContent);
  // A title changed a moment ago is still at its old place.
  const { rerender } = render(list('Amber', 'Zion', 'Arbors', 'Bright'));
  expect(titles()).toHaveLength(4);
  rerender(list('Dawn', 'Echo'));
  expect(titles()).toEqual([expect.stringContaining('Dawn'), expect.stringContaining('Echo')]);
  expect(complaints).not.toHaveBeenCalled();
});

it('is one stop for Tab, with the arrows inside, and Enter takes the focus to the entry', async () => {
  mount('?view=songwriters');
  await bar();
  await frame();
  const stops = () => Array.from(document.querySelectorAll<HTMLElement>('.sg-letters button')).filter((button) => button.tabIndex === 0);
  expect(stops()).toEqual([letter('A')]);
  act(() => letter('A').focus());
  fireEvent.keyDown(letter('A'), { key: 'ArrowRight' });
  expect(letter('B')).toHaveFocus();
  expect(stops()).toEqual([letter('B')]);
  fireEvent.keyDown(letter('B'), { key: 'End' });
  expect(letter('J')).toHaveFocus();
  fireEvent.keyDown(letter('J'), { key: 'ArrowLeft' });
  expect(letter('I')).toHaveFocus();
  fireEvent.keyDown(letter('I'), { key: 'Home' });
  fireEvent.keyDown(letter('A'), { key: 'ArrowDown' });
  fireEvent.click(letter('B'), { detail: 0 });
  expect(document.activeElement).toBe(rowsOf('B')[0].querySelector('button'));
});

describe('on a phone', () => {
  /** jsdom has no PointerEvent with a place. */
  const pointer = (type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', on: Element, clientY = 0, pointerId = 1) => {
    const event = createEvent[type](on);
    Object.entries({ isPrimary: pointerId === 1, button: 0, pointerId, clientX: 370, clientY }).forEach(([name, value]) => Object.defineProperty(event, name, { value }));
    fireEvent(on, event);
  };
  /** 27 letters of 20 px, from 100. */
  const at = (name: string) => 110 + ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].indexOf(name) * 20;
  const big = () => document.querySelector('.sg-letters-big')?.textContent;

  it('shows the letter under the finger large, and goes there when it lifts', async () => {
    windowOfWidth(390);
    mount('?view=songwriters');
    const nav = await bar();
    expect(Array.from(document.querySelectorAll('.sg-band-h'), (head) => head.textContent).slice(0, 3)).toEqual(['A', 'B', 'C']);
    (window.scrollTo as jest.Mock).mockClear();
    pointer('pointerDown', nav, at('A'));
    expect(big()).toBe('A');
    pointer('pointerMove', nav, at('C'));
    expect(big()).toBe('C');
    expect(window.scrollTo).not.toHaveBeenCalled();
    pointer('pointerUp', nav, at('C'));
    expect(big()).toBeUndefined();
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, placeOf(rowsOf('C')[0]));
    expect(marked()).toBe('C');
  });

  it('goes nowhere when the finger lifts on a letter with no entry, or the phone takes the touch', async () => {
    windowOfWidth(390);
    mount('?view=songwriters');
    const nav = await bar();
    (window.scrollTo as jest.Mock).mockClear();
    pointer('pointerDown', nav, at('B'));
    pointer('pointerMove', nav, at('X'));
    expect(big()).toBe('X');
    pointer('pointerUp', nav, at('X'));
    pointer('pointerDown', nav, at('B'));
    pointer('pointerCancel', nav);
    pointer('pointerUp', nav, at('B'));
    expect(big()).toBeUndefined();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('follows the first finger alone', async () => {
    windowOfWidth(390);
    mount('?view=songwriters');
    const nav = await bar();
    (window.scrollTo as jest.Mock).mockClear();
    pointer('pointerDown', nav, at('B'));
    pointer('pointerDown', nav, at('D'), 2);
    pointer('pointerMove', nav, at('E'), 2);
    pointer('pointerUp', nav, at('E'), 2);
    pointer('pointerCancel', nav, 0, 2);
    expect(big()).toBe('B');
    expect(window.scrollTo).not.toHaveBeenCalled();
    pointer('pointerUp', nav, at('C'));
    expect(marked()).toBe('C');
  });

  it('does not turn the page when a finger goes sideways over the letters', async () => {
    windowOfWidth(390);
    mount('?view=songwriters');
    const nav = await bar();
    const finger = (clientX: number) => [{ identifier: 1, clientX, clientY: 300 }];
    fireEvent.touchStart(nav, { touches: finger(350), changedTouches: finger(350) });
    for (const x of [300, 200]) fireEvent.touchMove(nav, { touches: finger(x), changedTouches: finger(x) });
    fireEvent.touchEnd(nav, { touches: [], changedTouches: finger(180) });
    expect(page()).toBeNull();
  });
});
