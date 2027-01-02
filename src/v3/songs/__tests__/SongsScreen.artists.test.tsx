/**
 * @jest-environment jsdom
 *
 * The artists of Songs (issue 793), over the made-up server of the fixtures: 61 people and the songs with none.
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fixtureArtists, fixturePage, fixturePageUsage, writtenLibrary } from '../fixtures/data';
import { windowOfWidth } from '../fixtures/width';
import { SongsScreen, type SongsLoaders } from '../SongsScreen';
import { ARTISTS } from '../view';

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

const made = writtenLibrary();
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

const names = () => Array.from(document.querySelectorAll('.sg-artists .sg-who-n'), (el) => el.textContent);
const titles = () => document.querySelectorAll('.sg-tbl .sg-t');
const params = () => Object.fromEntries(new URLSearchParams(window.location.search));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const artists = () => waitFor(() => expect(names().length).toBeGreaterThan(0));
const songs = () => waitFor(() => expect(titles().length).toBeGreaterThan(0));
const range = () => document.querySelector('.sg-pages-of')?.textContent;
async function goBack() {
  await act(async () => {
    const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
    window.history.back();
    await popped;
  });
}
const scrolledTo = (y: number) => Object.defineProperty(window, 'scrollY', { configurable: true, value: y });

beforeEach(() => {
  window.history.pushState(null, '', '/songs');
  window.sessionStorage.clear();
  windowOfWidth(1440);
  window.scrollTo = jest.fn() as unknown as typeof window.scrollTo;
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 5000 });
});
afterEach(() => {
  cleanup();
  scrolledTo(0);
  Reflect.deleteProperty(document.documentElement, 'scrollHeight');
});

it('switches to the artists and back, each a step for Back, with the focus on the switch', async () => {
  mount('?key=G');
  await songs();
  expect(button('Songs')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(button(ARTISTS.tab));
  await artists();
  expect(params()).toEqual({ view: 'songwriters' });
  expect(button(ARTISTS.tab)).toHaveAttribute('aria-pressed', 'true');
  expect(button(ARTISTS.tab)).toHaveFocus();
  expect(screen.queryByRole('button', { name: /^Filters/ })).toBeNull();
  await goBack();
  await songs();
  expect(params()).toEqual({ key: 'G' });
});

it('lists 50 artists A to Z with their numbers of songs, and the songs with none last', async () => {
  mount('?view=songwriters');
  await artists();
  expect(names()).toHaveLength(50);
  expect(names()[0]).toBe('Ana Alcaraz');
  expect(screen.getByText(`61 ${ARTISTS.many} · one library for every campus`)).toBeInTheDocument();
  expect(range()).toBe('1–50 of 62');
  fireEvent.click(button('Next page'));
  await waitFor(() => expect(range()).toBe('51–62 of 62'));
  expect(names().at(-1)).toBe(ARTISTS.none);
  expect(button(new RegExp(`^${ARTISTS.none}`))).toHaveTextContent('2 songs');
});

it('opens the songs of an artist, and goes back to the same page, place and row', async () => {
  const loaders = mount('?view=songwriters&page=2');
  await artists();
  await waitFor(() => expect(window.history.state?.songsShown).toBe(true));
  scrolledTo(300);
  fireEvent.scroll(window);
  const row = document.querySelectorAll<HTMLElement>('[data-artist]')[3];
  const name = row.dataset.artist!;
  const count = Number.parseInt(row.querySelector('.sg-who-c')!.textContent!, 10);
  fireEvent.click(row);
  await songs();
  expect(params()).toEqual({ songwriter: name });
  expect(titles()).toHaveLength(count);
  expect(loaders.page).toHaveBeenLastCalledWith(expect.objectContaining({ artist: name }));
  expect(screen.getByRole('heading', { name })).toBeInTheDocument();
  expect(button(ARTISTS.all)).toHaveFocus();
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);

  fireEvent.click(button(ARTISTS.all));
  await artists();
  expect(params()).toEqual({ view: 'songwriters', page: '2' });
  await waitFor(() => expect(window.scrollTo).toHaveBeenLastCalledWith(0, 300));
  expect(document.activeElement).toHaveAttribute('data-artist', name);
});

it('goes back to the same place after another sort, and when the songs never came', async () => {
  let answer = true;
  mount('?view=songwriters&page=2', { page: async (query) => (answer ? fixturePage(true, query, made) : new Promise(() => undefined)) });
  await artists();
  for (const comes of [true, false]) {
    answer = comes;
    scrolledTo(300);
    fireEvent.click(document.querySelectorAll('[data-artist]')[3]);
    if (comes) {
      await songs();
      fireEvent.click(button('Sung'));
      await waitFor(() => expect(params().sort).toBe('most'));
    }
    scrolledTo(0);
    (window.scrollTo as jest.Mock).mockClear();
    fireEvent.click(button(ARTISTS.all));
    await artists();
    expect(params()).toEqual({ view: 'songwriters', page: '2' });
    await waitFor(() => expect(window.scrollTo).toHaveBeenLastCalledWith(0, 300));
    expect(document.querySelectorAll('[data-artist]')[3]).toHaveFocus();
  }
});

it('keeps the search and filters when the list on screen is pressed again', async () => {
  mount('?key=G&find=a');
  await songs();
  fireEvent.click(button('Songs'));
  expect(params()).toEqual({ key: 'G', find: 'a' });
  cleanup();
  mount('?view=songwriters&find=ana');
  await artists();
  fireEvent.click(button(ARTISTS.tab));
  expect(params()).toEqual({ view: 'songwriters', find: 'ana' });
});

it('gives the focus to the switch when the name came by its link and is not on the page', async () => {
  mount('?songwriter=Jonas+Ferrer');
  await songs();
  fireEvent.click(button(ARTISTS.all));
  await artists();
  expect(button(ARTISTS.tab)).toHaveFocus();
});

it('says Songwriter wherever a song names one', async () => {
  mount('?missing=artist');
  await waitFor(() => expect(screen.getByRole('button', { name: /^Filters/ })).toBeEnabled());
  fireEvent.click(button(/^Filters/));
  expect(button(/No songwriter/)).toBeInTheDocument();
  expect(document.body.textContent).not.toMatch(/artist/i);
});

it('goes back to the artists by Back too, and to all songs by the switch', async () => {
  mount('?view=songwriters');
  await artists();
  fireEvent.click(document.querySelectorAll('[data-artist]')[0]);
  await songs();
  await goBack();
  await artists();
  fireEvent.click(document.querySelectorAll('[data-artist]')[0]);
  await songs();
  fireEvent.click(button('Songs'));
  await waitFor(() => expect(range()).toBe('1–50 of 120'));
  expect(params()).toEqual({});
});

it('keeps the artist while the songs are filtered, and clears the filter alone', async () => {
  mount('?songwriter=Ana+Alcaraz&find=zzz');
  await screen.findByText('No songs match “zzz”.');
  fireEvent.click(button('Clear filter'));
  await songs();
  expect(params()).toEqual({ songwriter: 'Ana Alcaraz' });
});

it('finds artists by a part of the name, and says when there is none', async () => {
  mount('?view=songwriters&page=2');
  await artists();
  const field = screen.getByRole('searchbox', { name: ARTISTS.find });
  fireEvent.change(field, { target: { value: 'ekstrom' } });
  await waitFor(() => expect(names()).toHaveLength(10));
  expect(names()[0]).toBe('Ana Ekström');
  expect(params()).toEqual({ view: 'songwriters', find: 'ekstrom' });
  fireEvent.change(field, { target: { value: 'nobody here' } });
  expect(await screen.findByText(`No ${ARTISTS.many} match “nobody here”.`)).toBeInTheDocument();
});

it('shows the songs with no artist', async () => {
  mount('?songwriter=%7Cnone');
  await songs();
  expect(titles()).toHaveLength(2);
  expect(screen.getByRole('heading', { name: ARTISTS.none })).toBeInTheDocument();
});

it('says so for an artist with no songs, and when the artists cannot be read', async () => {
  mount('?songwriter=Nobody');
  expect(await screen.findByText(`No songs of this ${ARTISTS.one}.`)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Clear filter' })).toBeNull();
  cleanup();
  let fail = true;
  mount('?view=songwriters', { artists: async (query) => (fail ? { ok: false, error: 'No.' } : fixtureArtists(query, made)) });
  const again = await screen.findByRole('button', { name: 'Try again' });
  fail = false;
  fireEvent.click(again);
  await artists();
});

it('opens a song over the artist’s songs, and closes back to them', async () => {
  mount('?songwriter=Ana+Alcaraz');
  await songs();
  const title = titles()[0] as HTMLElement;
  fireEvent.click(title);
  await waitFor(() => expect(params()).toEqual({ songwriter: 'Ana Alcaraz', song: title.dataset.songId }));
  await goBack();
  expect(params()).toEqual({ songwriter: 'Ana Alcaraz' });
});

it('has no switch where artists cannot be read, and then shows the songs for their address', async () => {
  mount('?view=songwriters', { artists: undefined });
  await songs();
  expect(screen.queryByRole('button', { name: ARTISTS.tab })).toBeNull();
});

it('shows the songs sung last under each name, on cards from 900 and in letter bands under it', async () => {
  const first = fixtureArtists({}, made).artists[0];
  mount('?view=songwriters');
  await artists();
  const card = document.querySelector<HTMLElement>('[data-artist="Ana Alcaraz"]')!;
  expect(Array.from(card.querySelectorAll('.sg-card-s'), (line) => line.textContent)).toEqual(first.recent.slice(0, 2));
  expect(card).toHaveTextContent(`${first.songs} songs`);
  cleanup();
  windowOfWidth(390);
  mount('?view=songwriters');
  await artists();
  const row = document.querySelector<HTMLElement>('[data-artist="Ana Alcaraz"]')!;
  expect(Array.from(row.querySelectorAll('.sg-who-s > span'), (title) => title.textContent)).toEqual(first.recent);
});

it('says when the one song of a card was sung, and nothing when that could not be read', async () => {
  const one = { name: 'Solo Writer', songs: 1, recent: ['Amber'] };
  const answer = (artist: object, more = {}) => async () =>
    ({ ok: true as const, artists: [{ ...one, ...artist }], total: 1, page: 1, pages: 1, artistCount: 1, letters: [['S', 0]] as Array<[string, number]>, ...more });
  const line = async (over: Partial<SongsLoaders>) => {
    mount('?view=songwriters', over);
    await artists();
    const lines = Array.from(document.querySelectorAll('.sg-card-s'), (el) => el.textContent);
    cleanup();
    return lines;
  };
  expect(await line({ artists: answer({ last: { date: '2026-12-27', campus: 'MNL' } }) })).toEqual(['Amber', expect.stringMatching(/^Sung 27 Dec.* · MNL$/)]);
  expect(await line({ artists: answer({}) })).toEqual(['Amber', 'Not sung yet']);
  expect(await line({ artists: answer({}, { usageFailed: true }) })).toEqual(['Amber']);
});

it.each([1440, 390])('shows nothing of what was sung from an earlier access while the list is read again, at %i', async (width) => {
  windowOfWidth(width);
  window.history.replaceState(window.history.state, '', '/songs?view=songwriters');
  let give: (() => void) | undefined;
  const last = { date: '2026-12-27', campus: 'MNL' };
  const answer = (recent: string) => ({ ok: true as const, artists: [{ name: 'Solo Writer', songs: 1, recent: [recent], theme: 'Grace', last }], total: 1, page: 1, pages: 1, artistCount: 1, letters: [] });
  const loaders: SongsLoaders = {
    page: async (query) => fixturePage(true, query, made),
    artists: jest.fn().mockResolvedValueOnce(answer('Amber')).mockReturnValueOnce(new Promise((done) => (give = () => done(answer('Cedar'))))),
    usage: async (ids) => fixturePageUsage(ids, made),
  };
  const { rerender } = render(<SongsScreen loaders={loaders} online access="all" />);
  await artists();
  const row = () => document.querySelector('[data-artist]')!;
  expect(row()).toHaveTextContent('Amber');
  rerender(<SongsScreen loaders={loaders} online access="less" />);
  expect(row().textContent).toBe('Solo Writer1 song');
  expect(row().className).not.toContain('v3-tone');
  await waitFor(() => expect(give).toBeDefined());
  await act(async () => give!());
  expect(row()).toHaveTextContent('Cedar');
});
