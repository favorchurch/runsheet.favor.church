/**
 * @jest-environment jsdom
 *
 * The screen's failure, timing and way-back paths. The modules under test are loaded inside each
 * test, so that without them every test fails on its own.
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createElement } from 'react';

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

type Loose = Record<string, any>;
const data = () => jest.requireActual<Loose>('../fixtures/data');

function mount(over: Loose = {}, props: Loose = {}) {
  const loaders = {
    library: jest.fn(over.library ?? (async () => ({ ok: true, canEdit: true, songs: data().fixtureLibrary(true) }))),
    words: jest.fn(over.words ?? (async () => ({ ok: true, words: data().fixtureWords() }))),
    usage: jest.fn(over.usage ?? (async () => ({ ok: true, usage: data().fixtureUsage() }))),
  };
  const view = () => createElement(jest.requireActual<Loose>('../SongsScreen').SongsScreen, { loaders, ...props });
  const rendered = render(view());
  return { loaders, rerender: () => rendered.rerender(view()) };
}

const titles = () => Array.from(document.querySelectorAll('.sg-tbl .sg-t'), (el) => el.textContent);
const listed = () => waitFor(() => expect(document.querySelector('.sg-t')).not.toBeNull());
const find = () => screen.getByRole('searchbox', { name: 'Find songs' });
const type = (value: string) => fireEvent.change(find(), { target: { value } });
const address = () => window.location.pathname + window.location.search;
const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** The filters are in the box under Filters. */
function openFilters() {
  if (!screen.queryByRole('group', { name: 'Show only' })) fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
}

function choose(chip: RegExp, option: RegExp) {
  openFilters();
  fireEvent.click(screen.getByRole('button', { name: chip }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: option }));
}

async function goBack() {
  await act(async () => {
    const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
    window.history.back();
    await popped;
  });
}

beforeEach(() => window.history.replaceState(null, '', '/songs'));
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

it('says once that the lyrics could not be searched, still answers, and asks again the next time', async () => {
  let retried: (value: Loose) => void = () => undefined;
  const answers: Array<Promise<Loose>> = [Promise.resolve({ ok: false, error: 'no' }), new Promise((resolve) => (retried = resolve))];
  const { loaders } = mount({ words: () => answers.shift()! });
  await listed();
  type('zzz');
  expect(await screen.findByText('Could not search the lyrics.')).toBeInTheDocument();
  expect(screen.getByText('No songs match “zzz”.')).toBeInTheDocument();
  expect(screen.queryByRole('status', { name: 'Loading songs' })).toBeNull();
  type('');
  type('harbour wall');
  await waitFor(() => expect(loaders.words).toHaveBeenCalledTimes(2));
  // While it is asked again the old failure is not the answer.
  await waitFor(() => expect(screen.getByRole('status', { name: 'Loading songs' })).toBeInTheDocument());
  expect(screen.queryByText('Could not search the lyrics.')).toBeNull();
  await act(async () => retried({ ok: true, words: data().fixtureWords() }));
  expect(titles().length).toBeGreaterThan(20);
});

it('writes fast typing in steps, completes it before a press, and never writes it over another step', async () => {
  mount();
  await listed();
  choose(/^Key$/, /^D/);
  const write = jest.spyOn(window.history, 'replaceState');
  for (const value of ['a', 'an', 'anc', 'anch']) type(value);
  expect(write.mock.calls.length).toBeLessThanOrEqual(1);
  // A press may leave the page: the address is complete before anything handles it.
  fireEvent.click(document.body);
  expect(address()).toBe('/songs?key=D&find=anch');
  type('ancho');
  type('anchor');
  await pause(500);
  expect(address()).toBe('/songs?key=D&find=anchor');
  type('anchor ');
  type('anchor d');
  // Back before the typed text is written: the step gone back to stays as it was.
  await goBack();
  await pause(500);
  expect(address()).toBe('/songs');
  expect(find()).toHaveValue('');
});

it('follows a link to /songs pressed on a filtered list, which fires no popstate', async () => {
  window.history.replaceState(null, '', '/songs?key=G');
  const { rerender } = mount();
  await listed();
  expect(titles().length).toBeLessThan(35);
  window.history.pushState(null, '', '/songs');
  rerender();
  await waitFor(() => expect(titles()).toHaveLength(35));
  openFilters();
  expect(screen.getByRole('button', { name: 'Key' })).toBeInTheDocument();
});

it('keeps the loading line, the error and Try again in view for a link to a song', async () => {
  window.history.replaceState(null, '', '/songs?song=1001');
  const answers = [false, true];
  mount({
    library: async () => (answers.shift() ? { ok: true, canEdit: true, songs: data().fixtureLibrary(true) } : { ok: false, error: 'no' }),
  });
  // Nothing stands over the list's place: the song waits for the library.
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText('Could not load the songs.')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).toBeNull();
  answers.splice(0, answers.length, true);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('dialog', { name: 'All My Days' })).toBeInTheDocument();
});

it('finds a title whichever apostrophe or quote was typed, and whichever Rock holds', async () => {
  const songs = [
    { id: 1, title: 'You’re Good', themes: [], archived: false },
    { id: 2, title: "Can't Stop", themes: [], archived: false },
    { id: 3, title: 'The “Way”', themes: [], archived: false },
  ];
  mount({ library: async () => ({ ok: true, canEdit: true, songs }) });
  await listed();
  type("you're");
  expect(titles()).toEqual(['You’re Good']);
  type('can’t');
  expect(titles()).toEqual(["Can't Stop"]);
  type('"way"');
  expect(titles()).toEqual(['The “Way”']);
});

it('narrows by Theme and by what is Missing, each in the address', async () => {
  mount();
  await listed();
  const all = data().fixtureLibrary(true).filter((song: Loose) => !song.archived);
  choose(/^Theme$/, /^Trust/);
  expect(new URLSearchParams(window.location.search).get('theme')).toBe('Trust');
  expect(titles()).toHaveLength(all.filter((song: Loose) => song.themes.includes('Trust')).length);
  expect(screen.getByRole('button', { name: 'Theme: Trust' })).toBeInTheDocument();
  choose(/^Theme/, /^Any theme/);
  choose(/^Missing$/, /^BPM/);
  expect(new URLSearchParams(window.location.search).get('missing')).toBe('BPM');
  expect(titles()).toHaveLength(all.filter((song: Loose) => !song.bpm).length);
  expect(screen.getByRole('button', { name: 'Missing: No BPM' })).toBeInTheDocument();
});

it('can close a song the library does not hold', async () => {
  window.history.replaceState(null, '', '/songs?song=999999');
  mount();
  await listed();
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Song' })).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(address()).toBe('/songs'));
  expect(screen.queryByRole('dialog')).toBeNull();
});
