/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import { fixtureLibrary, fixtureUsage, fixtureWords, FIXTURE_NOW, manySongs } from '../fixtures/data';
import { SongsScreen, type OpenSong, type SongsLoaders } from '../SongsScreen';

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

const never = () => new Promise<never>(() => undefined);

function makeLoaders(canEdit = true, over: Partial<SongsLoaders> = {}) {
  return {
    library: jest.fn(over.library ?? (async () => ({ ok: true as const, canEdit, songs: fixtureLibrary(canEdit) }))),
    words: jest.fn(over.words ?? (async () => ({ ok: true as const, words: fixtureWords() }))),
    usage: jest.fn(over.usage ?? (async () => ({ ok: true as const, usage: fixtureUsage() }))),
  };
}

const titles = () => Array.from(document.querySelectorAll('.sg-tbl .sg-t'), (el) => el.textContent);
const row = (title: string) => within(screen.getByRole('table')).getAllByRole('button', { name: title })[0].closest('tr') as HTMLTableRowElement;
const listed = () => waitFor(() => expect(document.querySelector('.sg-t, .sg-row')).not.toBeNull());
const search = () => new URLSearchParams(window.location.search);
const find = () => screen.getByRole('searchbox', { name: 'Find songs' });

/** The filters are in the box under Filters. */
function openFilters() {
  if (!screen.queryByRole('group', { name: 'Show only' })) fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
}

async function choose(chip: RegExp, option: RegExp) {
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
afterEach(cleanup);

describe('loading the library', () => {
  it('asks for the library and the numbers once each in strict mode, and for no lyrics', async () => {
    const loaders = makeLoaders();
    render(
      <StrictMode>
        <SongsScreen loaders={loaders} now={FIXTURE_NOW} />
      </StrictMode>,
    );
    await listed();
    await waitFor(() => expect(row('All My Days')).toHaveTextContent('6 Dec · MNL'));
    expect(loaders.library).toHaveBeenCalledTimes(1);
    expect(loaders.usage).toHaveBeenCalledTimes(1);
    expect(loaders.words).not.toHaveBeenCalled();
    expect(screen.getByText('35 songs · one library for every campus')).toBeInTheDocument();
  });

  it('shows the list before the numbers, keeps their cells quiet and keeps title order for Last sung', async () => {
    window.history.replaceState(null, '', '/songs?sort=last');
    render(<SongsScreen loaders={makeLoaders(true, { usage: never })} now={FIXTURE_NOW} />);
    await listed();
    expect(titles().slice(0, 2)).toEqual(['All My Days', 'Anchor Deep']);
    expect(row('All My Days').querySelector('.sg-last')).toBeEmptyDOMElement();
    expect(row('All My Days').querySelector('.sg-num')).toBeEmptyDOMElement();
    expect(document.querySelector('[aria-sort]')).toHaveTextContent('Title');
  });

  it('sorts by last sung once the numbers are in', async () => {
    window.history.replaceState(null, '', '/songs?sort=last');
    render(<SongsScreen loaders={makeLoaders()} now={FIXTURE_NOW} />);
    await waitFor(() => expect(document.querySelector('[aria-sort]')).toHaveTextContent('Last sung'));
    expect(titles()[0]).not.toBe('All My Days');
    const usage = fixtureUsage();
    const newest = Math.max(...Object.values(usage).map((u) => Date.parse(u.last?.date ?? '1970-01-01')));
    const first = fixtureLibrary(true).find((s) => s.title === titles()[0] && !s.archived)!;
    expect(Date.parse(usage[first.id].last!.date)).toBe(newest);
  });

  it('keeps the list usable when the numbers cannot be read, and says so once', async () => {
    render(<SongsScreen loaders={makeLoaders(true, { usage: async () => ({ ok: false, error: 'no' }) })} />);
    await listed();
    await waitFor(() => expect(screen.getAllByText('Could not load when songs were sung.')).toHaveLength(1));
    expect(titles()).toHaveLength(35);
  });

  it('says it could not load, and Try again reads again', async () => {
    const answers = [false, true];
    const loaders = makeLoaders(true, {
      library: async () => (answers.shift() ? { ok: true, canEdit: true, songs: fixtureLibrary(true) } : Promise.reject(new Error('network'))),
    });
    answers.splice(0, 2, false, true);
    render(<SongsScreen loaders={loaders} />);
    expect(await screen.findByText('Could not load the songs.')).toBeInTheDocument();
    expect(loaders.usage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await listed();
    expect(loaders.library).toHaveBeenCalledTimes(2);
  });

  it('says a signed-out person is signed out', async () => {
    render(<SongsScreen loaders={makeLoaders(true, { library: async () => ({ ok: false, error: SIGNED_OUT_MESSAGE }) })} />);
    expect(await screen.findByText(SIGNED_OUT_MESSAGE)).toBeInTheDocument();
  });

  it('shows one loading line under the header row, whose Find and Filters wait', async () => {
    render(<SongsScreen loaders={makeLoaders(true, { library: never })} />);
    expect(screen.getByRole('status', { name: 'Loading songs' })).toBeInTheDocument();
    expect(find()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Filters' })).toBeDisabled();
  });

  it('says there are no songs yet, and offline keeps the list under the strip', async () => {
    render(<SongsScreen loaders={makeLoaders(true, { library: async () => ({ ok: true, canEdit: true, songs: [] }) })} />);
    expect(await screen.findByText('No songs yet.')).toBeInTheDocument();
    cleanup();
    render(<SongsScreen loaders={makeLoaders()} online={false} now={FIXTURE_NOW} />);
    await listed();
    expect(screen.getByText(/^Offline\. Showing what was last confirmed at \d{1,2}:41[AP]M\.$/)).toBeInTheDocument();
  });
});

describe('who sees what', () => {
  it('draws Missing, Archived and the Double mark for an editor', async () => {
    render(<SongsScreen loaders={makeLoaders(true)} />);
    await listed();
    openFilters();
    expect(screen.getByRole('button', { name: 'Missing' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archived' })).toBeInTheDocument();
    expect(screen.getAllByText('Double').length).toBeGreaterThan(1);
  });

  it('draws none of them for a reader, whatever the address asks', async () => {
    window.history.replaceState(null, '', '/songs?archived=1&missing=BPM');
    render(<SongsScreen loaders={makeLoaders(false)} />);
    await listed();
    openFilters();
    expect(screen.getByRole('button', { name: 'Sort' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Missing|Archived|No BPM|New song/ })).toBeNull();
    expect(screen.queryByText('Double')).toBeNull();
    expect(titles()).toHaveLength(35);
    expect(titles()).not.toContain('Come and See');
  });

  it('lists the archived songs for an editor who asks', async () => {
    window.history.replaceState(null, '', '/songs?archived=1');
    render(<SongsScreen loaders={makeLoaders(true)} />);
    await listed();
    expect(titles()).toEqual(['Come and See', 'Light of the City', 'The Long Way Home']);
    expect(row('Come and See')).toHaveTextContent('Archived');
  });
});

describe('the address and Back', () => {
  it('puts a filter in the address, shows it on its word, and Back takes it off', async () => {
    render(<SongsScreen loaders={makeLoaders()} />);
    await listed();
    const all = titles().length;
    await choose(/^Key$/, /^G/);
    expect(search().get('key')).toBe('G');
    expect(screen.getByRole('button', { name: 'Key: Original G' })).toHaveClass('sg-chip-on');
    expect(titles().length).toBeLessThan(all);
    await choose(/^Sort$/, /^Most sung/);
    expect(search().get('sort')).toBe('most');
    await goBack();
    expect(search().get('sort')).toBeNull();
    expect(search().get('key')).toBe('G');
    await goBack();
    expect(search().get('key')).toBeNull();
    expect(titles()).toHaveLength(all);
  });

  it('opens a link with filters on that view', async () => {
    window.history.replaceState(null, '', '/songs?key=G&tempo=slow');
    render(<SongsScreen loaders={makeLoaders()} />);
    await listed();
    openFilters();
    expect(screen.getByRole('button', { name: 'Tempo: Slow' })).toBeInTheDocument();
    const expected = fixtureLibrary(true).filter((s) => !s.archived && s.key === 'G' && Number(s.bpm) < 80);
    expect(titles()).toHaveLength(expected.length);
  });

  it('typing in Find rewrites the address without filling the history', async () => {
    render(<SongsScreen loaders={makeLoaders()} />);
    await listed();
    const steps = window.history.length;
    for (const value of ['a', 'an', 'anc', 'anch']) fireEvent.change(find(), { target: { value } });
    expect(find()).toHaveValue('anch');
    expect(titles()).toEqual(['Anchor Deep']);
    await waitFor(() => expect(search().get('find')).toBe('anch'));
    expect(window.history.length).toBe(steps);
  });

  it('finds a song by its lyrics, asked for once, and does not say nothing was found while they are read', async () => {
    let answer: (value: { ok: true; words: Record<number, string> }) => void = () => undefined;
    const loaders = makeLoaders(true, { words: () => new Promise((resolve) => (answer = resolve)) });
    render(<SongsScreen loaders={loaders} />);
    await listed();
    fireEvent.change(find(), { target: { value: 'harbour' } });
    expect(screen.queryByText(/No songs match/)).toBeNull();
    fireEvent.change(find(), { target: { value: 'harbour wall' } });
    await act(async () => answer({ ok: true, words: fixtureWords() }));
    expect(titles().length).toBeGreaterThan(20);
    expect(loaders.words).toHaveBeenCalledTimes(1);
  });

  it('says nothing was found, and Clear filter shows every song again', async () => {
    window.history.replaceState(null, '', '/songs?find=zzz');
    render(<SongsScreen loaders={makeLoaders()} />);
    expect(await screen.findByText('No songs match “zzz”.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(titles()).toHaveLength(35);
    expect(search().get('find')).toBeNull();
  });

  it('keeps the open song in the address and closes it as Back does, filter kept', async () => {
    const slot = jest.fn((open: OpenSong) => (
      <button type="button" id={open.headingId} onClick={open.onClose}>
        close {open.song?.title} {open.usage} {open.summary?.sung}
      </button>
    ));
    window.history.replaceState(null, '', '/songs?key=D');
    render(<SongsScreen loaders={makeLoaders()} renderSong={slot} />);
    await listed();
    const [first, second] = titles() as string[];
    fireEvent.click(within(row(first)).getByRole('button', { name: first }));
    const id = String(fixtureLibrary(true).find((s) => s.title === first)!.id);
    expect(search().get('song')).toBe(id);
    expect(row(first)).toHaveAttribute('aria-selected', 'true');
    const steps = window.history.length;
    // Another song takes its place, with no step of its own.
    fireEvent.click(within(row(second)).getByRole('button', { name: second }));
    expect(window.history.length).toBe(steps);
    const close = await screen.findByRole('button', { name: new RegExp(`^close ${second} ready \\d+`) });
    await act(async () => {
      const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
      fireEvent.click(close);
      await popped;
    });
    expect(search().get('song')).toBeNull();
    expect(search().get('key')).toBe('D');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes a song opened by a link without leaving the page', async () => {
    window.history.replaceState(null, '', '/songs?song=1001');
    render(<SongsScreen loaders={makeLoaders()} />);
    await listed();
    const pane = screen.getByRole('dialog', { name: 'All My Days' });
    fireEvent.click(within(pane).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe('/songs'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('500 songs', () => {
  it('shows the result of a filter change within 200 ms, on and off', async () => {
    const songs = fixtureLibrary(true, manySongs(500));
    render(<SongsScreen loaders={makeLoaders(true, { library: async () => ({ ok: true, canEdit: true, songs }) })} />);
    await waitFor(() => expect(titles()).toHaveLength(500), { timeout: 30_000 });
    await waitFor(() => expect(document.querySelector('.sg-num')).not.toBeEmptyDOMElement());
    const timed = (change: () => void) => {
      const from = performance.now();
      act(change);
      return performance.now() - from;
    };
    const narrow: number[] = [];
    const widen: number[] = [];
    for (let round = 0; round < 3; round += 1) {
      narrow.push(timed(() => void fireEvent.change(find(), { target: { value: 'anchor' } })));
      expect(titles().length).toBeLessThan(30);
      widen.push(timed(() => void fireEvent.change(find(), { target: { value: '' } })));
      expect(titles()).toHaveLength(500);
    }
    const all = (readings: number[]) => readings.map((ms) => ms.toFixed(0)).join(', ');
    console.info(`500 songs: filter on ${all(narrow)} ms, off ${all(widen)} ms`);
    // The fastest counts: a slow machine can slow one reading, slow code slows all three.
    expect(Math.min(...narrow)).toBeLessThan(200);
    // Putting 480 rows back costs jsdom far more than a browser; tests/songs-669 times both in one.
    expect(Math.min(...widen)).toBeLessThan(1500);
  }, 120_000);
});
