/**
 * @jest-environment jsdom
 *
 * The Songs list in pages (issue 669), over the made-up server of the fixtures: 120 songs, so three pages.
 */
import '@testing-library/jest-dom';
import { Suspense, use } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import type { SongsPageAnswer, SongsQuery } from '@/lib/v3/songs/types';
import { fixtureEditing, fixtureHistory, fixturePage, fixturePageUsage, fixtureSong, pagedLibrary } from '../fixtures/data';
import { windowOfWidth } from '../fixtures/width';
import { SongsScreen, type SongsLoaders, type SongsScreenProps } from '../SongsScreen';

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

function mount(
  search = '',
  {
    canEdit = true,
    page,
    song,
    usage,
    props = {},
  }: { canEdit?: boolean; page?: SongsLoaders['page']; song?: SongsLoaders['song']; usage?: SongsLoaders['usage']; props?: Partial<SongsScreenProps> } = {},
) {
  if (search !== null) window.history.replaceState(window.history.state, '', '/songs' + search);
  const editing = fixtureEditing({ made: pagedLibrary() });
  const held = () => editing.library(pagedLibrary());
  const answer = async (query: SongsQuery) => fixturePage(canEdit, query, held());
  const loaders = {
    page: jest.fn(page ?? answer),
    usage: jest.fn(usage ?? (async (ids: number[]) => fixturePageUsage(ids, held()))),
    song: jest.fn(song ?? (async (id: number) => ({ ok: true as const, canEdit, song: fixtureSong(id, canEdit)! }))),
    history: jest.fn(async (id: number) => ({ ok: true as const, history: fixtureHistory(id)! })),
    editing: canEdit ? editing : undefined,
  };
  const view = (more: Partial<SongsScreenProps> = {}) => (
    <div className="v3 v3-main">
      <SongsScreen loaders={loaders} {...props} {...more} />
    </div>
  );
  const rendered = render(view());
  return { loaders, answer, unmount: rendered.unmount, rerender: (more: Partial<SongsScreenProps>) => rendered.rerender(view(more)) };
}

const titles = () => Array.from(document.querySelectorAll('.sg-tbl .sg-t'), (el) => el.textContent);
const listed = () => waitFor(() => expect(document.querySelector('.sg-t')).not.toBeNull());
const params = () => new URLSearchParams(window.location.search);
const find = () => screen.getByRole('searchbox', { name: 'Find songs' });
const type = (value: string) => fireEvent.change(find(), { target: { value } });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const range = () => document.querySelector('.sg-pages-of')?.textContent;
const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const turn = async (name: 'Next page' | 'Previous page', expected: string) => {
  fireEvent.click(button(name));
  await waitFor(() => expect(range()).toBe(expected));
};

/** The songs whose name does not start with the one hidden note. */
const withoutNote = () =>
  Array.from(document.querySelectorAll('.sg-tbl tbody tr, .sg-row'), (row) => {
    const notes = row.querySelectorAll('svg.sg-name-i[aria-hidden="true"]');
    return notes.length === 1 && row.querySelector('.sg-name')?.firstElementChild === notes[0] ? null : row.textContent;
  }).filter((name) => name !== null);

it.each([1440, 390])('at %i every song has a music note before its title, which is not read out', async (width) => {
  windowOfWidth(width);
  mount();
  await waitFor(() => expect(document.querySelectorAll('.sg-t, .sg-row')).toHaveLength(50));
  expect(withoutNote()).toEqual([]);
});

function choose(chip: RegExp, option: RegExp) {
  if (!screen.queryByRole('group', { name: 'Show only' })) fireEvent.click(button(/^Filters/));
  fireEvent.click(button(chip));
  fireEvent.click(screen.getByRole('menuitemradio', { name: option }));
}

async function goBack() {
  await act(async () => {
    const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
    window.history.back();
    await popped;
  });
}

/** jsdom does not scroll. */
const scrolledTo = (y: number) => Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
/** Nor has it a height, which a return to a place waits for. */
const tall = (height = 5000) => Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: height });

/** Answers that wait to be given, in the order they were asked. */
function held() {
  const asked: Array<{ query: SongsQuery; answer: (value: SongsPageAnswer) => void }> = [];
  const page = (query: SongsQuery) => new Promise<SongsPageAnswer>((answer) => asked.push({ query, answer }));
  const give = (at: number, value: SongsPageAnswer = fixturePage(true, asked[at].query, pagedLibrary())) => act(async () => asked[at].answer(value));
  return { asked, page, give };
}

beforeEach(() => {
  window.history.pushState(null, '', '/songs');
  window.sessionStorage.clear();
  windowOfWidth(1440);
  window.scrollTo = jest.fn() as unknown as typeof window.scrollTo;
});
afterEach(() => {
  cleanup();
  scrolledTo(0);
  tall(0);
  jest.restoreAllMocks();
});

describe('a swipe on a phone', () => {
  const finger = (x: number, y: number) => [{ identifier: 1, clientX: x, clientY: y }];
  /** Down at the first point, over the others, and up at the last. */
  function swipe(points: [number, number][], on: Element = document.querySelectorAll('.sg-row')[5]) {
    const first = finger(...points[0]);
    fireEvent.touchStart(on, { touches: first, changedTouches: first });
    points.slice(1).forEach((point) => fireEvent.touchMove(on, { touches: finger(...point), changedTouches: finger(...point) }));
    fireEvent.touchEnd(on, { touches: [], changedTouches: finger(...points.at(-1)!) });
  }
  const left: [number, number][] = [[300, 300], [270, 302], [180, 305]];
  const right: [number, number][] = [[180, 300], [210, 302], [300, 305]];
  const phone = async (search = '', options: Parameters<typeof mount>[1] = {}) => {
    windowOfWidth(390);
    const mounted = mount(search, options);
    await waitFor(() => expect(document.querySelector('.sg-row')).not.toBeNull());
    return mounted;
  };

  it('to the left opens the next page, to the right the one before, and each is a step for Back', async () => {
    await phone();
    expect(document.querySelector('.sg-pages-n')).toHaveTextContent('Page 1 of 3');
    swipe(left);
    await waitFor(() => expect(range()).toBe('51–100 of 120'));
    expect(params().get('page')).toBe('2');
    expect(document.querySelector('.sg-pages-n')).toHaveTextContent('Page 2 of 3');
    swipe(left);
    await waitFor(() => expect(range()).toBe('101–120 of 120'));
    swipe(right);
    await waitFor(() => expect(range()).toBe('51–100 of 120'));
    await goBack();
    await waitFor(() => expect(range()).toBe('101–120 of 120'));
  });

  it('goes nowhere past the ends', async () => {
    const { loaders } = await phone();
    swipe(right);
    expect(params().get('page')).toBeNull();
    cleanup();
    await phone('?page=3');
    swipe(left);
    expect(params().get('page')).toBe('3');
    expect(loaders.page).toHaveBeenCalledTimes(1);
  });

  it.each<[string, [number, number][]]>([
    ['short', [[300, 300], [285, 300], [275, 300]]],
    ['upward', [[300, 300], [297, 280], [200, 180]]],
    ['slanted', [[300, 300], [280, 305], [200, 380]]],
    ['from the left edge', [[10, 300], [60, 300], [200, 300]]],
    ['from the right edge', [[window.innerWidth - 10, 300], [900, 300], [700, 300]]],
  ])('that is %s leaves the page', async (_, points) => {
    await phone('?page=2');
    swipe(points);
    await pause(20);
    expect(params().get('page')).toBe('2');
  });

  it('with two fingers leaves the page', async () => {
    await phone('?page=2');
    const row = document.querySelector('.sg-row')!;
    fireEvent.touchStart(row, { touches: finger(300, 300), changedTouches: finger(300, 300) });
    fireEvent.touchStart(row, { touches: [...finger(300, 300), { identifier: 2, clientX: 100, clientY: 300 }], changedTouches: [] });
    fireEvent.touchMove(row, { touches: [], changedTouches: finger(180, 300) });
    fireEvent.touchEnd(row, { touches: [], changedTouches: finger(180, 300) });
    expect(params().get('page')).toBe('2');
  });

  it.each(['touchEnd', 'touchCancel'] as const)('whose row goes away under the finger, as the next page arrives, still ends: %s', async (last) => {
    const { asked, page, give } = held();
    windowOfWidth(390);
    mount('', { page });
    await waitFor(() => expect(asked).toHaveLength(1));
    await give(0);
    swipe(left);
    await waitFor(() => expect(asked).toHaveLength(2));
    const row = document.querySelectorAll('.sg-row')[5];
    const list = document.querySelector<HTMLElement>('.sg-list')!;
    fireEvent.touchStart(row, { touches: finger(300, 300), changedTouches: finger(300, 300) });
    fireEvent.touchMove(row, { touches: finger(200, 300), changedTouches: finger(200, 300) });
    expect(list.style.translate).not.toBe('');
    await give(1);
    expect(row.isConnected).toBe(false);
    fireEvent[last](row, { touches: [], changedTouches: finger(180, 300) });
    await waitFor(() => expect(list.style.translate).toBe(''));
    expect(params().get('page')).toBe(last === 'touchEnd' ? '3' : '2');
    await pause(100);
    fireEvent.click(button(/^Filters/));
    expect(screen.getByRole('group', { name: 'Show only' })).toBeInTheDocument();
  });

  it("while the page's loading state hides the list, leaves the list straight", async () => {
    windowOfWidth(390);
    const Wait = ({ read }: { read?: Promise<void> }) => {
      if (read) use(read);
      return null;
    };
    const loaders: SongsLoaders = {
      page: async (query) => fixturePage(true, query, pagedLibrary()),
      usage: async (ids) => fixturePageUsage(ids, pagedLibrary()),
    };
    const view = (read?: Promise<void>) => (
      <Suspense fallback={<p>Loading the page</p>}>
        <Wait read={read} />
        <div className="v3 v3-main">
          <SongsScreen loaders={loaders} />
        </div>
      </Suspense>
    );
    const { rerender } = render(view());
    await waitFor(() => expect(document.querySelectorAll('.sg-row')).toHaveLength(50));
    const row = document.querySelectorAll('.sg-row')[5];
    const list = document.querySelector<HTMLElement>('.sg-list')!;
    fireEvent.touchStart(row, { touches: finger(300, 300), changedTouches: finger(300, 300) });
    fireEvent.touchMove(row, { touches: finger(270, 300), changedTouches: finger(270, 300) });
    fireEvent.touchMove(row, { touches: finger(240, 300), changedTouches: finger(240, 300) });
    expect(list.style.translate).toMatch(/px/);
    let done = () => undefined as void;
    const read = new Promise<void>((resolve) => (done = resolve));
    await act(async () => rerender(view(read)));
    expect(screen.getByText('Loading the page')).toBeInTheDocument();
    fireEvent.touchEnd(row, { touches: [], changedTouches: finger(290, 300) });
    await pause(1500);
    await act(async () => done());
    await waitFor(() => expect(screen.queryByText('Loading the page')).toBeNull());
    expect(document.querySelector('.sg-list')).toBe(list);
    expect(list.style.translate).toBe('');
  });

  it('with a menu open leaves the page', async () => {
    await phone('?page=2');
    fireEvent.click(button(/^Filters/));
    fireEvent.click(button(/^Key/));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    swipe(left);
    expect(params().get('page')).toBe('2');
  });

  it('after a page that was not read, asks for it again', async () => {
    const { asked, page } = held();
    windowOfWidth(390);
    mount('', { page });
    await waitFor(() => expect(asked).toHaveLength(1));
    await act(async () => asked[0].answer(fixturePage(true, asked[0].query, pagedLibrary())));
    swipe(left);
    await waitFor(() => expect(asked).toHaveLength(2));
    await act(async () => asked[1].answer({ ok: false, error: 'Could not load songs from Rock. Try again.' }));
    swipe(left);
    await waitFor(() => expect(asked).toHaveLength(3));
    expect(asked[2].query.page).toBe(2);
  });

  it('does not open the song under the finger, and the next press does', async () => {
    await phone();
    const row = document.querySelectorAll('.sg-row')[5];
    swipe([[300, 300], [280, 300], [270, 300]], row);
    fireEvent.click(row);
    expect(params().get('song')).toBeNull();
    await pause(100);
    fireEvent.click(row);
    await waitFor(() => expect(params().get('song')).not.toBeNull());
  });

  it('does nothing with a song open, with Filters open, while typing, without a connection, or from 900', async () => {
    await phone('?song=9000');
    swipe(left, document.querySelector('.sg-pane')!);
    expect(params().get('page')).toBeNull();
    cleanup();

    await phone();
    fireEvent.click(button(/^Filters/));
    swipe(left);
    expect(params().get('page')).toBeNull();
    cleanup();

    await phone();
    find().focus();
    swipe(left);
    expect(params().get('page')).toBeNull();
    cleanup();

    await phone('', { props: { online: false } });
    swipe(left);
    expect(params().get('page')).toBeNull();
    cleanup();

    windowOfWidth(1440);
    mount();
    await listed();
    swipe(left, document.querySelector('.sg-t')!);
    expect(params().get('page')).toBeNull();
  });
});

describe('the page control', () => {
  it('shows 50 songs, says which of how many, and is off at the ends', async () => {
    mount();
    await listed();
    expect(titles()).toHaveLength(50);
    expect(range()).toBe('1–50 of 120');
    expect(button('Previous page')).toBeDisabled();
    await turn('Next page', '51–100 of 120');
    expect(button('Previous page')).toBeEnabled();
    await turn('Next page', '101–120 of 120');
    expect(titles()).toHaveLength(20);
    expect(titles().at(-1)).toBe('Zion Lantern');
    expect(button('Next page')).toBeDisabled();
  });

  it('shows Last sung and Sung of the page it turned to', async () => {
    const { loaders } = mount();
    await listed();
    await turn('Next page', '51–100 of 120');
    const { songs, usage } = pagedLibrary();
    const onPage = fixturePage(true, { page: 2 }, pagedLibrary()).songs;
    await waitFor(() => expect(loaders.usage).toHaveBeenLastCalledWith(onPage.map((song) => song.id)));
    const sung = onPage.find((song) => usage[song.id]?.sung && songs.filter((other) => other.title === song.title).length === 1)!;
    const row = () => within(screen.getByRole('table')).getByRole('button', { name: sung.title }).closest('tr')!;
    await waitFor(() => expect(row().querySelector('.sg-num')).toHaveTextContent(String(usage[sung.id].sung)));
    expect(row().querySelector('.sg-last')).toHaveTextContent(usage[sung.id].last!.campus!);
  });

  it('shows the rows of a new page without numbers until theirs are read', async () => {
    let give = () => {};
    const answers = (ids: number[]) => fixturePageUsage(ids, pagedLibrary());
    let asked = 0;
    mount('', {
      usage: (ids) => (++asked === 1 ? Promise.resolve(answers(ids)) : new Promise((resolve) => (give = () => resolve(answers(ids))))),
    });
    await listed();
    const cells = () => Array.from(document.querySelectorAll('.sg-tbl tbody .sg-num'), (cell) => cell.textContent);
    await waitFor(() => expect(cells().every(Boolean)).toBe(true));
    await turn('Next page', '51–100 of 120');
    expect(cells()).toEqual(Array(50).fill(''));
    await act(async () => give());
    expect(cells().every(Boolean)).toBe(true);
  });

  it('is not there when one page holds the songs', async () => {
    mount('?find=zion');
    await waitFor(() => expect(titles()).toEqual(['Zion Lantern']));
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
  });

  it('is a step for Back, and starts at the top of the list', async () => {
    mount();
    await listed();
    const first = titles();
    const steps = window.history.length;
    scrolledTo(900);
    await turn('Next page', '51–100 of 120');
    expect(window.history.length).toBe(steps + 1);
    expect(params().toString()).toBe('page=2');
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
    await goBack();
    await waitFor(() => expect(titles()).toEqual(first));
    expect(params().toString()).toBe('');
  });
});

describe('the page in the address', () => {
  it.each([
    [1440, 'Close'],
    [390, 'Back to Songs'],
  ])('opens on it, and closing a song at %i keeps the page, the focus and the scroll place', async (width, close) => {
    tall();
    windowOfWidth(width);
    mount('?page=2');
    // A phone has rows and no table: both name their song by `data-song-id`.
    const row = () => document.querySelectorAll<HTMLButtonElement>('[data-song-id]')[3]!;
    await waitFor(() => expect(row()).toBeDefined());
    expect(range()).toBe('51–100 of 120');
    const id = row().dataset.songId;
    scrolledTo(900);
    (window.scrollTo as jest.Mock).mockClear();
    fireEvent.click(row());
    const back = await screen.findByRole('button', { name: close });
    // Under 900 the song takes the list's place, and starts at its top.
    if (width < 900) {
      expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
      scrolledTo(0);
    }
    await act(async () => {
      const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
      fireEvent.click(back);
      await popped;
    });
    expect(params().toString()).toBe('page=2');
    expect(range()).toBe('51–100 of 120');
    expect(row().dataset.songId).toBe(id);
    expect(row()).toHaveFocus();
    // Over the list, the window never moved it.
    if (width < 900) await waitFor(() => expect(window.scrollTo).toHaveBeenLastCalledWith(0, 900));
    else expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('goes to the last page for one past the end, with no step of its own', async () => {
    window.history.pushState(null, '', '/songs?page=9');
    const steps = window.history.length;
    const { loaders } = mount('?page=9');
    await listed();
    await waitFor(() => expect(params().toString()).toBe('page=3'));
    expect(range()).toBe('101–120 of 120');
    expect(window.history.length).toBe(steps);
    await pause(50);
    expect(loaders.page).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a filter', () => choose(/^Key$/, /^G/), 'key'],
    ['a sort', () => choose(/^Sort$/, /^Newest/), 'sort'],
    ['a filter of editors', () => choose(/^Missing$/, /^BPM/), 'missing'],
  ])('is the first one again with %s, in the same step', async (_what, change, name) => {
    mount('?page=3');
    await listed();
    const steps = window.history.length;
    change();
    expect(params().has(name)).toBe(true);
    expect(params().has('page')).toBe(false);
    expect(window.history.length).toBe(steps + 1);
    await waitFor(() => expect(range()).not.toBe('101–120 of 120'));
    await goBack();
    await waitFor(() => expect(range()).toBe('101–120 of 120'));
  });

  it('is the first one again with a search, which rewrites the step', async () => {
    mount('?page=3');
    await listed();
    const steps = window.history.length;
    type('a');
    await waitFor(() => expect(params().toString()).toBe('find=a'));
    expect(window.history.length).toBe(steps);
  });
});

describe('asking the server', () => {
  it('asks once for the text typed, not once a key', async () => {
    const { loaders } = mount();
    await listed();
    jest.useFakeTimers();
    const wait = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
    // Slower than most people type: a key a quarter of a second asks nothing yet.
    for (const value of ['z', 'zi', 'zio', 'zion']) {
      type(value);
      await wait(250);
    }
    expect(loaders.page).toHaveBeenCalledTimes(1);
    await wait(100);
    jest.useRealTimers();
    expect(loaders.page).toHaveBeenCalledTimes(2);
    expect(loaders.page).toHaveBeenLastCalledWith(expect.objectContaining({ find: 'zion', page: 1 }));
    await waitFor(() => expect(titles()).toEqual(['Zion Lantern']));
  });

  it('says so when the page came without the numbers it is sorted by', async () => {
    const { loaders } = mount('?sort=last', {
      page: async (query) => {
        const { usage: _usage, ...answer } = fixturePage(true, { ...query, sort: 'az' }, pagedLibrary());
        return { ...answer, usageFailed: true };
      },
    });
    await listed();
    expect(screen.getByText('Could not load when songs were sung.')).toBeInTheDocument();
    expect(titles().slice(0, 2)).toEqual(fixturePage(true, {}, pagedLibrary()).songs.slice(0, 2).map((song) => song.title));
    expect(document.querySelector('[aria-sort]')).toHaveTextContent('Title');
    expect(loaders.usage).not.toHaveBeenCalled();
  });

  it('finds a song of the last page, by its title and by its lyrics', async () => {
    mount();
    await listed();
    expect(titles()).not.toContain('Zion Lantern');
    type('zion');
    await waitFor(() => expect(titles()).toEqual(['Zion Lantern']));
    type('');
    await waitFor(() => expect(titles()).toHaveLength(50));
    type('cobalt bells');
    await waitFor(() => expect(titles()).toEqual(['Zion Lantern']));
  });

  it('counts the menus over the whole library, not the page', async () => {
    mount();
    await listed();
    const inG = pagedLibrary().songs.filter((song) => !song.archived && song.key === 'G').length;
    expect(inG).toBeGreaterThan(titles().length / 2);
    fireEvent.click(button(/^Filters/));
    fireEvent.click(button('Key'));
    expect(screen.getByRole('menuitemradio', { name: `G ${inG}` })).toBeInTheDocument();
  });

  it('never replaces a newer answer with a late one', async () => {
    const server = held();
    mount('', { page: server.page });
    await waitFor(() => expect(server.asked).toHaveLength(1));
    await server.give(0);
    type('anchor');
    await waitFor(() => expect(server.asked).toHaveLength(2));
    type('zion');
    await waitFor(() => expect(server.asked).toHaveLength(3));
    await server.give(2);
    expect(titles()).toEqual(['Zion Lantern']);
    await server.give(1);
    expect(titles()).toEqual(['Zion Lantern']);
  });

  it('keeps the rows while a page loads, and says that it does', async () => {
    const server = held();
    mount('', { page: server.page });
    await waitFor(() => expect(server.asked).toHaveLength(1));
    await server.give(0);
    const first = titles();
    const said = () => screen.getAllByRole('status').map((el) => el.textContent);
    fireEvent.click(button('Next page'));
    expect(titles()).toEqual(first);
    expect(said()).toContain('Loading songs');
    expect(document.querySelector('.sg-list')).toHaveAttribute('aria-busy', 'true');
    await server.give(1);
    expect(titles()).not.toEqual(first);
    expect(said()).not.toContain('Loading songs');
  });

  it.each([
    ['a refusal', { ok: false as const, error: 'Could not load songs from Rock. Try again.' }, 'Could not load these songs.'],
    ['a signed-out person', { ok: false as const, error: SIGNED_OUT_MESSAGE }, SIGNED_OUT_MESSAGE],
  ])('keeps what is shown after %s, and Try again asks again', async (_what, refusal, said) => {
    const server = held();
    mount('', { page: server.page });
    await waitFor(() => expect(server.asked).toHaveLength(1));
    await server.give(0);
    const first = titles();
    fireEvent.click(button('Next page'));
    await server.give(1, refusal);
    expect(screen.getByRole('alert')).toHaveTextContent(said);
    expect(titles()).toEqual(first);
    fireEvent.click(button('Try again'));
    await waitFor(() => expect(server.asked).toHaveLength(3));
    await server.give(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(range()).toBe('51–100 of 120');
  });

  it('asks for the same page when its step is pressed again after it failed', async () => {
    const server = held();
    mount('', { page: server.page });
    await waitFor(() => expect(server.asked).toHaveLength(1));
    await server.give(0);
    fireEvent.click(button('Next page'));
    await server.give(1, { ok: false, error: 'no' });
    fireEvent.click(button('Next page'));
    await waitFor(() => expect(server.asked).toHaveLength(3));
    expect(server.asked[2].query.page).toBe(2);
  });

  it('keeps nothing of the earlier access when the read with the new one fails', async () => {
    const server = held();
    const { rerender } = mount('', { page: server.page });
    await waitFor(() => expect(server.asked).toHaveLength(1));
    await server.give(0);
    rerender({ access: 'less' });
    await server.give(1, { ok: false, error: 'no' });
    expect(titles()).toEqual([]);
    expect(screen.getByText('Could not load the songs.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New song' })).toBeNull();
  });

  it('shows no Missing count of the earlier access while the list is read again', async () => {
    const server = held();
    const { rerender } = mount('', { page: server.page });
    await waitFor(() => expect(server.asked).toHaveLength(1));
    await server.give(0);
    fireEvent.click(button(/^Filters/));
    fireEvent.click(button(/^Missing$/));
    const withCount = () => screen.getAllByRole('menuitemradio').filter((item) => /\d/.test(item.textContent!));
    expect(withCount()).toHaveLength(7);
    rerender({ access: 'less' });
    await waitFor(() => expect(server.asked).toHaveLength(2));
    expect(screen.getByRole('menuitemradio', { name: 'BPM' })).toBeInTheDocument();
    expect(withCount()).toEqual([]);
  });
});

describe('without a connection', () => {
  it('keeps the page on screen, says why, and asks once the connection is back', async () => {
    const { loaders, rerender } = mount();
    await listed();
    const first = titles();
    rerender({ online: false });
    expect(screen.getByText('Search and pages need a connection.')).toBeInTheDocument();
    expect(button('Next page')).toBeDisabled();
    type('zzz');
    await pause(400);
    expect(loaders.page).toHaveBeenCalledTimes(1);
    expect(titles()).toEqual(first);
    rerender({ online: true });
    await waitFor(() => expect(screen.getByText('No songs match “zzz”.')).toBeInTheDocument());
    expect(screen.queryByText('Search and pages need a connection.')).toBeNull();
  });

  it('never says no songs match for what it could not ask', async () => {
    const { rerender } = mount('?find=zzz');
    await screen.findByText('No songs match “zzz”.');
    rerender({ online: false });
    type('anchor');
    await pause(400);
    expect(screen.queryByText(/No songs/)).toBeNull();
    expect(screen.getByText('Search and pages need a connection.')).toBeInTheDocument();
  });
});

describe('a saved song', () => {
  it('has the list asked again, and leaves it when it no longer matches', async () => {
    const { loaders } = mount('?find=zion&key=G&song=9000&edit=1');
    await screen.findByLabelText('Title');
    await waitFor(() => expect(titles()).toEqual(['Zion Lantern']));
    fireEvent.change(screen.getByLabelText('Original key'), { target: { value: 'E' } });
    const asked = loaders.page.mock.calls.length;
    await act(async () => void fireEvent.click(button('Save')));
    await waitFor(() => expect(document.querySelector('.sg-facts')?.textContent).toContain('Original keyE'));
    await waitFor(() => expect(titles()).toEqual([]));
    expect(loaders.page.mock.calls.length).toBe(asked + 1);
  });

  it('is read again once the list was read after the save: Rock may hold another by then', async () => {
    let bpm = '';
    mount('?find=zion&song=9000&edit=1', { song: async () => ({ ok: true, canEdit: true, song: { ...fixtureSong(9000, true)!, bpm } }) });
    fireEvent.change(await screen.findByLabelText('BPM'), { target: { value: '96' } });
    await act(async () => void fireEvent.click(button('Save')));
    const facts = () => document.querySelector('.sg-facts')?.textContent;
    await waitFor(() => expect(facts()).toContain('BPM96'));
    await act(async () => {
      const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
      fireEvent.click(button('Close'));
      await popped;
    });
    bpm = '100';
    type('');
    await waitFor(() => expect(titles()).toHaveLength(50));
    type('zion');
    await waitFor(() => expect(titles()).toEqual(['Zion Lantern']));
    fireEvent.click(button('Zion Lantern'));
    await waitFor(() => expect(facts()).toContain('BPM100'));
  });

  it('shows its new values in the row before the list is read again', async () => {
    const server = held();
    mount('?find=zion&song=9000&edit=1', { page: server.page });
    await waitFor(() => expect(server.asked).toHaveLength(1));
    await server.give(0);
    fireEvent.change(await screen.findByLabelText('BPM'), { target: { value: '96' } });
    await act(async () => void fireEvent.click(button('Save')));
    await waitFor(() => expect(server.asked).toHaveLength(2));
    expect(document.querySelector('.sg-tbl tbody tr')).toHaveTextContent('96');
  });
});

describe('a song that is not on the page', () => {
  it.each([
    ['an editor', true],
    ['a reader', false],
  ])('opens by its link for %s, also with the address of its form', async (_who, canEdit) => {
    const { loaders } = mount('?song=9000', { canEdit });
    const pane = await screen.findByRole('dialog', { name: 'Zion Lantern' });
    expect(await within(pane).findByText(/Cobalt bells/)).toBeInTheDocument();
    await waitFor(() => expect(within(pane).getByText('Not sung yet')).toBeInTheDocument());
    expect(loaders.usage).toHaveBeenCalledWith([9000]);
    cleanup();
    mount('?song=9000&edit=1', { canEdit });
    if (canEdit) expect(await screen.findByLabelText('Title')).toHaveValue('Zion Lantern');
    else expect(await screen.findByText(/Cobalt bells/)).toBeInTheDocument();
    expect(screen.queryAllByRole('form')).toHaveLength(canEdit ? 1 : 0);
  });

  /** A song of the second page that was sung. */
  const sungApart = () => {
    const made = pagedLibrary();
    return fixturePage(true, { page: 2 }, made).songs.find((song) => made.usage[song.id]?.sung)!;
  };

  it('shows how often it was sung', async () => {
    const song = sungApart();
    const { sung } = pagedLibrary().usage[song.id];
    mount(`?song=${song.id}`);
    const pane = await screen.findByRole('dialog', { name: song.title });
    expect(await within(pane).findByText(new RegExp(`^Sung ${sung} times?$`))).toBeInTheDocument();
  });

  it('says so when its numbers could not be read', async () => {
    const song = sungApart();
    mount(`?song=${song.id}`, {
      usage: async (ids) => (ids.length === 1 ? { ok: false, error: 'no' } : fixturePageUsage(ids, pagedLibrary())),
    });
    const pane = await screen.findByRole('dialog', { name: song.title });
    expect(await within(pane).findByText('number not loaded')).toBeInTheDocument();
  });

  it('that is archived has no form, also by the address of one', async () => {
    const editing = fixtureEditing();
    const made = { ...pagedLibrary(), songs: pagedLibrary().songs.concat({ id: 1004, title: 'Come and See', themes: [], archived: true }) };
    window.history.replaceState(null, '', '/songs?song=1004&edit=1');
    render(
      <SongsScreen
        loaders={{
          page: async (query) => fixturePage(true, query, made),
          usage: async (ids) => fixturePageUsage(ids),
          song: async (id) => ({ ok: true, canEdit: true, song: fixtureSong(id, true)! }),
          history: async (id) => ({ ok: true, history: fixtureHistory(id)! }),
          editing,
        }}
      />,
    );
    expect(await screen.findByText('Archived.')).toBeInTheDocument();
    await waitFor(() => expect(params().toString()).toBe('song=1004'));
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Edit|Save)$/ })).toBeNull();
  });
});

describe('the form of a new song', () => {
  it('points out a title of another page, and offers every theme of the library', async () => {
    mount('?key=D&new=1');
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'zion lantern' } });
    expect((await screen.findByText('Already in the library:')).closest('.v3-note')).toHaveTextContent('Zion Lantern');
    const offered = Array.from(document.querySelectorAll('datalist[id$="-themes"] option'), (el) => el.getAttribute('value'));
    const themes = new Set(pagedLibrary().songs.flatMap((song) => song.themes));
    expect(offered.sort()).toEqual([...themes].sort());
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Something New' } });
    expect(screen.queryByText('Already in the library:')).toBeNull();
    await pause(400);
    expect(screen.queryByText('Already in the library:')).toBeNull();
  });
});

describe('coming back to the list', () => {
  it('after a reload or a service, returns to its page and place', async () => {
    tall();
    const { unmount } = mount('?page=2');
    await listed();
    await waitFor(() => expect(window.history.state?.songsShown).toBe(true));
    scrolledTo(700);
    fireEvent.scroll(window);
    unmount();
    scrolledTo(0);
    (window.scrollTo as jest.Mock).mockClear();
    mount(null as unknown as string);
    await listed();
    expect(range()).toBe('51–100 of 120');
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 700));
  });

  it('goes back to its place once, not again when the list is emptied and filled', async () => {
    tall();
    windowOfWidth(390);
    window.sessionStorage.setItem('v3-songs-places', JSON.stringify({ '/songs': 700 }));
    window.history.replaceState({ songsShown: true }, '', '/songs?song=9000');
    mount(null as unknown as string);
    const back = await screen.findByRole('button', { name: 'Back to Songs' });
    await waitFor(() => expect(document.querySelector('.sg-row')).not.toBeNull());
    fireEvent.click(back);
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 700));
    (window.scrollTo as jest.Mock).mockClear();
    type('zzz');
    await screen.findByText('No songs match “zzz”.');
    type('');
    await waitFor(() => expect(document.querySelector('.sg-row')).not.toBeNull());
    await pause(50);
    expect(window.scrollTo).not.toHaveBeenCalledWith(0, 700);
  });

  it.each([
    ['in its window', 1440, true],
    ['as a page', 390, true],
    ['not open', 1440, false],
  ])('after the page\'s loading state, is where it was: a song %s, closed meanwhile', async (_, width, opens) => {
    tall();
    windowOfWidth(width);
    const Until = ({ read }: { read?: Promise<void> }) => {
      if (read) use(read);
      return null;
    };
    const page = async (query: SongsQuery) => fixturePage(true, query, pagedLibrary());
    const loaders: SongsLoaders = { page, usage: async (ids) => fixturePageUsage(ids, pagedLibrary()) };
    const view = (read?: Promise<void>) => (
      <Suspense fallback={<p>Loading the page</p>}>
        <Until read={read} />
        <SongsScreen loaders={loaders} />
      </Suspense>
    );
    const { rerender } = render(view());
    await waitFor(() => expect(document.querySelectorAll('.sg-t, .sg-row')).toHaveLength(50));
    scrolledTo(700);
    if (opens) {
      fireEvent.click(document.querySelectorAll('.sg-t, .sg-row')[12]);
      await waitFor(() => expect(params().get('song')).not.toBeNull());
      // The song's own page is scrolled too: that is not the list's place.
      if (width === 390) scrolledTo(300);
    }
    let done = () => undefined as void;
    const read = new Promise<void>((resolve) => (done = resolve));
    await act(async () => rerender(view(read)));
    expect(screen.getByText('Loading the page')).toBeInTheDocument();
    scrolledTo(0);
    if (opens) await goBack();
    (window.scrollTo as jest.Mock).mockClear();
    await act(async () => done());
    await waitFor(() => expect(screen.queryByText('Loading the page')).toBeNull());
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 700);
  });

  it('on a new visit, starts at the top', async () => {
    tall();
    window.sessionStorage.setItem('v3-songs-places', JSON.stringify({ '/songs': 700 }));
    mount();
    await listed();
    await pause(50);
    expect(window.scrollTo).not.toHaveBeenCalledWith(0, 700);
  });
});
