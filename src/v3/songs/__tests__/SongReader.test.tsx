/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import type { SongAnswer, SongHistory, SongHistoryAnswer, SongPage, SongUsageAnswer } from '@/lib/v3/songs/types';
import { FIXTURE_NOW, fixtureHistory, fixtureLibrary, fixtureSong, fixtureUsage, fixtureWords } from '../fixtures/data';
import { windowOfWidth } from '../fixtures/width';
import { SongsScreen, type SongsLoaders } from '../SongsScreen';

jest.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));

const never = () => new Promise<never>(() => undefined);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeLoaders(canEdit = true, over: Partial<SongsLoaders> = {}) {
  return {
    library: jest.fn(over.library ?? (async () => ({ ok: true as const, canEdit, songs: fixtureLibrary(canEdit) }))),
    words: jest.fn(over.words ?? (async () => ({ ok: true as const, words: fixtureWords() }))),
    usage: jest.fn(over.usage ?? (async () => ({ ok: true as const, usage: fixtureUsage() }))),
    song: jest.fn(
      over.song ??
        (async (id: number): Promise<SongAnswer> => {
          const song = fixtureSong(id, canEdit);
          return song ? { ok: true, canEdit, song } : { ok: false, error: 'Not found.', notFound: true };
        }),
    ),
    history: jest.fn(
      over.history ??
        (async (id: number): Promise<SongHistoryAnswer> => {
          const history = fixtureHistory(id);
          return history ? { ok: true, history } : { ok: false, error: 'Not found.', notFound: true };
        }),
    ),
  };
}

const listed = () => waitFor(() => expect(document.querySelector('.sg-t, .sg-row')).not.toBeNull());

const SAMPLE_SONG: SongPage = {
  id: 1001,
  title: 'All My Days',
  artist: 'Harbor Street',
  key: 'G',
  bpm: '72',
  time: '4/4',
  ccli: '7104412',
  themes: ['Trust', 'Devotion'],
  added: '2024-01-01',
  changed: '2026-12-01',
  archived: false,
  sections: [{ title: 'Verse 1', content: 'First line\n<img src=x onerror=alert(1)>' }],
  sheets: [
    { label: 'Chord chart', url: 'https://files.example/chart.pdf' },
    { label: 'Unsafe', url: 'javascript:alert(1)' },
  ],
  youtubeUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
};

const SAMPLE_HISTORY: SongHistory = {
  last: { serviceId: 901, date: '2026-12-06', campus: 'MNL', time: '9AM', name: 'Sunday Service', key: 'A' },
  keys: [
    { key: 'G', count: 4, original: true },
    { key: 'A', count: 1, original: false },
  ],
  unrecorded: 6,
  coming: [
    { serviceId: 950, date: '2027-01-02', campus: 'MNL', time: '5PM', name: 'Saturday Service', key: 'G' },
  ],
  past: [
    { serviceId: 901, date: '2026-12-06', campus: 'MNL', time: '9AM', name: 'Sunday Service', key: 'A' },
    { serviceId: 902, date: '2026-11-29', campus: 'BNE', time: '10AM', name: 'Sunday Service', key: 'G' },
    { serviceId: 903, date: '2026-11-22', campus: 'SEL', time: '11AM', name: 'Sunday Service' },
    { serviceId: 904, date: '2026-11-18', campus: 'MNL', time: '7PM', name: 'Prayer Night' },
    { serviceId: 905, date: '2026-11-15', campus: null, time: '8PM', name: 'Global Service', key: 'Bb-B' },
    { serviceId: 906, date: '2026-11-08', campus: 'MNL', time: '9AM', name: 'Sunday Service' },
    { serviceId: 907, date: '2026-11-01', campus: 'BNE', time: '10AM', name: 'Sunday Service' },
  ],
};

beforeEach(() => {
  window.history.replaceState(null, '', '/songs');
  windowOfWidth(1440);
  window.scrollTo = jest.fn() as unknown as typeof window.scrollTo;
});

afterEach(cleanup);

function inOrder(parts: Array<Element | null>) {
  parts.slice(1).forEach((part, i) => {
    expect(part).not.toBeNull();
    expect(parts[i]!.compareDocumentPosition(part!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
}

describe('one song reader', () => {
  it('renders sections in order, keeps keys distinct, sanitizes links and lyrics as text, and defers YouTube', async () => {
    window.history.replaceState(null, '', '/songs?song=1001');
    const loaders = makeLoaders(true, {
      song: async () => ({ ok: true, canEdit: true, song: SAMPLE_SONG }),
      usage: never,
    });
    render(<SongsScreen loaders={loaders} now={FIXTURE_NOW} />);
    const pane = await screen.findByRole('dialog', { name: 'All My Days' });
    await within(pane).findByText('Original key');

    // Facts, lyrics and video show without waiting for usage or history.
    expect(loaders.history).not.toHaveBeenCalled();
    const body = pane.querySelector('.sg-body')!;
    const lyrics = within(pane).getByRole('heading', { name: 'Lyrics' });
    inOrder([
      body.querySelector('.sg-facts'),
      body.querySelector('.sg-themes'),
      lyrics,
      body.querySelector('.sg-files'),
      within(pane).getByRole('heading', { name: 'Video' }),
      body.querySelector('.sg-sung-b'),
      body.querySelector('.sg-foot'),
    ]);
    // Two parts side by side: the lyrics alone, and the rest.
    const [words, rest] = Array.from(body.querySelector('.sg-cols')!.children);
    expect(words).toContainElement(lyrics);
    for (const part of ['.sg-files', '.song-video', '.sg-sung-b']) expect(rest.querySelector(part)).not.toBeNull();

    // Sung starts closed with a spinner while usage is loading.
    const sungBtn = within(pane).getByRole('button', { name: 'Sung' });
    expect(sungBtn).toHaveAttribute('aria-expanded', 'false');
    expect(sungBtn.querySelector('.sg-sung-w')).not.toBeNull();

    // Chord sheets go through safeHref.
    expect(within(pane).getByRole('link', { name: 'Chord chart' })).toHaveAttribute('href', 'https://files.example/chart.pdf');
    expect(within(pane).queryByRole('link', { name: 'Unsafe' })).toBeNull();

    // Lyrics are plain text, never HTML.
    expect(pane.querySelector('.sg-lyrics img')).toBeNull();
    expect(within(pane).getByText(/<img src=x onerror=alert\(1\)>/)).toBeInTheDocument();

    const iframe = await within(pane).findByTitle('All My Days on YouTube');
    expect(iframe).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/M7lc1UVf-VE');
    expect(iframe).toHaveAttribute('loading', 'lazy');
    expect(iframe).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    expect(within(pane).getByRole('link', { name: 'Watch on YouTube' })).toHaveAttribute('rel', 'noopener noreferrer');

    // Last line shows added and changed dates (no author).
    expect(body.querySelector('.sg-foot')).toHaveTextContent('In the library since 1 Jan 2024. Changed 1 Dec 2026.');
  });

  it('says that the sign-in ended, for the song and for the Sung list, instead of blaming the connection', async () => {
    window.history.replaceState(null, '', '/songs?song=1001');
    const signedOut = async () => ({ ok: false as const, error: SIGNED_OUT_MESSAGE });
    render(<SongsScreen loaders={makeLoaders(true, { song: signedOut })} now={FIXTURE_NOW} />);
    const songAlert = await screen.findByRole('alert');
    expect(songAlert).toHaveTextContent(SIGNED_OUT_MESSAGE);
    expect(songAlert).not.toHaveTextContent('Check your connection');
    cleanup();

    const song = async () => ({ ok: true as const, canEdit: true, song: SAMPLE_SONG });
    render(<SongsScreen loaders={makeLoaders(true, { song, history: signedOut })} now={FIXTURE_NOW} />);
    const pane = await screen.findByRole('dialog', { name: 'All My Days' });
    fireEvent.click(await within(pane).findByRole('button', { name: /Sung/ }));
    const sungAlert = await screen.findByRole('alert');
    expect(sungAlert).toHaveTextContent(SIGNED_OUT_MESSAGE);
    expect(sungAlert).not.toHaveTextContent('Check your connection');
  });

  it('calls readSongHistory only on first open, shows retry on failure, and filters/paginates Past', async () => {
    window.history.replaceState(null, '', '/songs?song=1001');
    const usage = { 1001: { sung: 7, coming: 1, last: { date: '2026-12-06', campus: 'MNL' as const } } };
    const first = deferred<SongHistoryAnswer>();
    const second = deferred<SongHistoryAnswer>();
    const loaders = makeLoaders(true, {
      song: async () => ({ ok: true, canEdit: true, song: SAMPLE_SONG }),
      usage: async () => ({ ok: true, usage }),
      history: jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
    });
    render(<SongsScreen loaders={loaders} now={FIXTURE_NOW} />);
    const pane = await screen.findByRole('dialog', { name: 'All My Days' });
    const sungBtn = await within(pane).findByRole('button', { name: /Sung 7 times/ });
    expect(sungBtn).toHaveTextContent('last 6 Dec 2026');
    expect(sungBtn).toHaveAttribute('aria-expanded', 'false');
    expect(loaders.history).not.toHaveBeenCalled();

    // First open triggers readSongHistory once.
    fireEvent.click(sungBtn);
    expect(sungBtn).toHaveAttribute('aria-expanded', 'true');
    expect(loaders.song).toHaveBeenCalledWith(1001);
    expect(loaders.history).toHaveBeenCalledTimes(1);
    expect(loaders.history).toHaveBeenCalledWith(1001);
    expect(within(pane).getByRole('status', { name: 'Loading services' })).toBeInTheDocument();

    // Failure shows inside the Sung section with Try again.
    await act(async () => first.resolve({ ok: false, error: 'boom' }));
    expect(await within(pane).findByRole('alert')).toHaveTextContent('Could not load where this song was sung.');
    fireEvent.click(within(pane).getByRole('button', { name: 'Try again' }));
    expect(loaders.history).toHaveBeenCalledTimes(2);

    await act(async () => second.resolve({ ok: true, history: SAMPLE_HISTORY }));

    // Last line, keys played with (original), unrecorded count.
    expect(pane.querySelector('.sg-last')).toHaveTextContent('Last SUN 6 Dec 2026 · MNL 9AM · Key A');
    expect(pane.querySelector('.sg-last b.sg-k, .sg-last .sg-k b')).toHaveTextContent('Key A');
    expect(pane.querySelector('.sg-keys')).toHaveTextContent('Played in G ×4 (original) · A ×1');
    expect(pane.querySelector('.sg-keys')).toHaveTextContent('Key not recorded for 6 older services');

    // Coming comes before Past.
    const comingH = within(pane).getByRole('heading', { name: 'Coming' });
    const pastH = within(pane).getByRole('heading', { name: 'Past' });
    expect(comingH.compareDocumentPosition(pastH) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Day word coloring: SAT blue, SUN red, WED neutral.
    const comingRow = pane.querySelectorAll('.sg-uses')[0].querySelector('.sg-use')!;
    expect(comingRow).toHaveAttribute('href', '/services/950');
    expect(comingRow.querySelector('.sg-day')).toHaveClass('sg-sat');
    expect(comingRow.querySelector('.sg-day')).toHaveTextContent('SAT');

    const pastList = pane.querySelectorAll('.sg-uses')[1];
    expect(pastList.querySelectorAll('li')).toHaveLength(5);
    expect(pastList.querySelectorAll('.sg-day')[0]).toHaveClass('sg-sun');
    expect(pastList.querySelectorAll('.sg-day')[3]).not.toHaveClass('sg-sat');
    expect(pastList.querySelectorAll('.sg-day')[3]).not.toHaveClass('sg-sun');
    // Global service has no campus blank.
    expect(pastList.querySelectorAll('.sg-use-w')[4]).toHaveTextContent(/^8PM$/);

    // Show all 7 -> campus chip resets showAll without clicking Show fewer first.
    fireEvent.click(within(pane).getByRole('button', { name: 'Show all 7' }));
    expect(pastList.querySelectorAll('li')).toHaveLength(7);

    // Campus chips filter Past and reset showAll back to 5 when cleared.
    const campusGroup = within(pane).getByRole('group', { name: 'Campus' });
    fireEvent.click(within(campusGroup).getByRole('button', { name: /^BNE 2/ }));
    expect(pastList.querySelectorAll('li')).toHaveLength(2);
    expect(within(pane).queryByRole('button', { name: /Show all/ })).toBeNull();
    fireEvent.click(within(campusGroup).getByRole('button', { name: /^BNE 2/ }));
    expect(pastList.querySelectorAll('li')).toHaveLength(5);

    // Show all 7 -> Show fewer.
    fireEvent.click(within(pane).getByRole('button', { name: 'Show all 7' }));
    expect(pastList.querySelectorAll('li')).toHaveLength(7);
    fireEvent.click(within(pane).getByRole('button', { name: 'Show fewer' }));
    expect(pastList.querySelectorAll('li')).toHaveLength(5);

    // Close and re-open Sung: readSongHistory is NOT called again.
    fireEvent.click(sungBtn);
    expect(sungBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(sungBtn);
    expect(sungBtn).toHaveAttribute('aria-expanded', 'true');
    expect(loaders.history).toHaveBeenCalledTimes(2);
  });

  it('shows "number not loaded" and still opens when usage fails, and plain "Not sung yet" when never sung', async () => {
    window.history.replaceState(null, '', '/songs?song=1001');
    const loaders = makeLoaders(true, {
      usage: async () => ({ ok: false, error: 'no' }),
      history: jest.fn(async () => ({ ok: true as const, history: SAMPLE_HISTORY })),
    });
    const { unmount } = render(<SongsScreen loaders={loaders} now={FIXTURE_NOW} />);
    const pane = await screen.findByRole('dialog', { name: 'All My Days' });
    const sungBtn = await within(pane).findByRole('button', { name: /number not loaded/ });
    fireEvent.click(sungBtn);
    expect(loaders.history).toHaveBeenCalledTimes(1);
    expect(await within(pane).findByText('Coming')).toBeInTheDocument();
    unmount();

    // Never sung and not planned: Rest in This (1024).
    window.history.replaceState(null, '', '/songs?song=1024');
    render(<SongsScreen loaders={makeLoaders()} now={FIXTURE_NOW} />);
    const emptyPane = await screen.findByRole('dialog', { name: 'Rest in This' });
    expect(await within(emptyPane).findByText('Not sung yet')).toBeInTheDocument();
    expect(within(emptyPane).getByText('No artist yet')).toBeInTheDocument();
    expect(within(emptyPane).getByText('No lyrics yet.')).toBeInTheDocument();
    expect(within(emptyPane).queryByRole('button', { name: /Not sung yet|Sung/ })).toBeNull();
    expect(emptyPane.querySelectorAll('.sg-fact dd')[0]).toHaveTextContent('Not set');
  });

  it('shows loading, error with Try again, and not-found states for loadSong', async () => {
    window.history.replaceState(null, '', '/songs?song=1001');
    const first = deferred<SongAnswer>();
    const second = deferred<SongAnswer>();
    const loadSong = jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { unmount } = render(<SongsScreen loaders={makeLoaders(true, { song: loadSong })} now={FIXTURE_NOW} />);
    const pane = await screen.findByRole('dialog', { name: 'All My Days' });
    expect(within(pane).getByRole('status', { name: 'Loading song' })).toBeInTheDocument();

    await act(async () => first.resolve({ ok: false, error: 'boom' }));
    expect(await within(pane).findByRole('alert')).toHaveTextContent('Could not load this song.');
    fireEvent.click(within(pane).getByRole('button', { name: 'Try again' }));
    expect(loadSong).toHaveBeenCalledTimes(2);
    await act(async () => second.resolve({ ok: true, canEdit: true, song: SAMPLE_SONG }));
    expect(await within(pane).findByText('Original key')).toBeInTheDocument();
    unmount();

    render(
      <SongsScreen
        loaders={makeLoaders(true, { song: async () => ({ ok: false, error: 'Not found.', notFound: true }) })}
        now={FIXTURE_NOW}
      />,
    );
    const missingPane = await screen.findByRole('dialog');
    expect(await within(missingPane).findByText('This song is not in the library.')).toBeInTheDocument();
    expect(within(missingPane).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('keeps Sung expandable when coming only, and keeps it open if opened while usage loads', async () => {
    window.history.replaceState(null, '', '/songs?song=1001');
    const { unmount } = render(
      <SongsScreen
        loaders={makeLoaders(true, {
          song: async () => ({ ok: true, canEdit: true, song: SAMPLE_SONG }),
          usage: async () => ({ ok: true, usage: { 1001: { sung: 0, coming: 2 } } }),
        })}
        now={FIXTURE_NOW}
      />,
    );
    const comingPane = await screen.findByRole('dialog', { name: 'All My Days' });
    const comingBtn = await within(comingPane).findByRole('button', { name: /Not sung yet.*2 coming/ });
    expect(comingBtn).toHaveAttribute('aria-expanded', 'false');
    unmount();

    const usageD = deferred<SongUsageAnswer>();
    render(
      <SongsScreen
        loaders={makeLoaders(true, {
          song: async () => ({ ok: true, canEdit: true, song: SAMPLE_SONG }),
          usage: () => usageD.promise,
          history: async () => ({ ok: true, history: { keys: [], unrecorded: 0, coming: [], past: [] } }),
        })}
        now={FIXTURE_NOW}
      />,
    );
    const pane = await screen.findByRole('dialog', { name: 'All My Days' });
    const sungBtn = await within(pane).findByRole('button', { name: 'Sung' });
    sungBtn.focus();
    fireEvent.click(sungBtn);
    await act(async () => usageD.resolve({ ok: true, usage: {} }));
    expect(within(pane).getByRole('button', { name: /Not sung yet/ })).toHaveFocus();
    expect(await within(pane).findByText('It shows here once a service has it.')).toBeInTheDocument();
  });

  it('handles mobile/nocookie YouTube URLs, rejects channel URLs, and omits dangling separators on timeless Global Last lines', async () => {
    window.history.replaceState(null, '', '/songs?song=1001');
    const { unmount } = render(
      <SongsScreen
        loaders={makeLoaders(true, {
          song: async () => ({ ok: true, canEdit: true, song: { ...SAMPLE_SONG, youtubeUrl: 'https://www.youtube.com/c/FavorChurch/videos' } }),
          history: async () => ({
            ok: true,
            history: {
              last: { serviceId: 999, date: '2026-11-15', campus: null, time: '', name: 'Global Gathering' },
              keys: [],
              unrecorded: 0,
              coming: [],
              past: [{ serviceId: 999, date: '2026-11-15', campus: null, time: '', name: 'Global Gathering' }],
            },
          }),
        })}
        now={FIXTURE_NOW}
      />,
    );
    const pane = await screen.findByRole('dialog', { name: 'All My Days' });
    await within(pane).findByText('Original key');
    expect(pane.querySelector('iframe')).toBeNull();
    fireEvent.click(within(pane).getByRole('button', { name: /Sung/ }));
    expect(await within(pane).findByText(/Last/)).toHaveTextContent(/^Last SUN 15 Nov 2026$/);
    unmount();

    render(
      <SongsScreen
        loaders={makeLoaders(true, {
          song: async () => ({ ok: true, canEdit: true, song: { ...SAMPLE_SONG, youtubeUrl: 'https://m.youtube.com/watch?v=M7lc1UVf-VE' } }),
        })}
        now={FIXTURE_NOW}
      />,
    );
    const mobilePane = await screen.findByRole('dialog', { name: 'All My Days' });
    expect(await within(mobilePane).findByTitle('All My Days on YouTube')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/M7lc1UVf-VE');
  });

  it('says an archived song is archived without date or author, even for a reader via link', async () => {
    window.history.replaceState(null, '', '/songs?song=1004');
    render(<SongsScreen loaders={makeLoaders(false)} now={FIXTURE_NOW} />);
    const pane = await screen.findByRole('dialog', { name: 'Come and See' });
    expect(await within(pane).findByText(/Archived\./)).toBeInTheDocument();
    expect(pane).toHaveTextContent('Come and See');
    expect(pane.textContent).not.toMatch(/Oct|Mara Santos|by /i);
  });

  it('deduplicates readSong and readSongHistory in StrictMode and handles single-campus, same-date, and bad video URLs', async () => {
    window.history.replaceState(null, '', '/songs?song=1001');
    const loaders = makeLoaders(true, {
      song: async () => ({
        ok: true,
        canEdit: true,
        song: { ...SAMPLE_SONG, added: '2024-01-01', changed: '2024-01-01', youtubeUrl: 'https://youtu.be/a/b' },
      }),
      history: async () => ({
        ok: true,
        history: {
          last: { serviceId: 901, date: '2026-12-06', campus: 'MNL', time: '9AM', name: 'Sunday Service', key: 'A' },
          keys: [],
          unrecorded: 0,
          coming: [],
          past: [
            { serviceId: 901, date: '2026-12-06', campus: 'MNL', time: '9AM', name: 'Sunday Service', key: 'A' },
            { serviceId: 902, date: '2026-11-29', campus: 'MNL', time: '9AM', name: 'Sunday Service', key: 'G' },
          ],
        },
      }),
    });
    render(
      <StrictMode>
        <SongsScreen loaders={loaders} now={FIXTURE_NOW} />
      </StrictMode>,
    );
    const pane = await screen.findByRole('dialog', { name: 'All My Days' });
    await within(pane).findByText('Original key');
    expect(loaders.song).toHaveBeenCalledTimes(1);
    expect(loaders.song).toHaveBeenCalledWith(1001);
    expect(within(pane).queryByTitle('All My Days on YouTube')).toBeNull();
    expect(pane.querySelector('.sg-foot')).toHaveTextContent(/^In the library since 1 Jan 2024\.$/);

    fireEvent.click(within(pane).getByRole('button', { name: /Sung/ }));
    await within(pane).findByRole('heading', { name: 'Past' });
    expect(loaders.history).toHaveBeenCalledTimes(1);
    expect(loaders.history).toHaveBeenCalledWith(1001);
    expect(within(pane).queryByRole('group', { name: 'Campus' })).toBeNull();
    cleanup();

    // Reject short YouTube watch ID.
    render(
      <SongsScreen
        loaders={makeLoaders(true, {
          song: async () => ({ ok: true, canEdit: true, song: { ...SAMPLE_SONG, youtubeUrl: 'https://www.youtube.com/watch?v=short' } }),
        })}
        now={FIXTURE_NOW}
      />,
    );
    const shortPane = await screen.findByRole('dialog', { name: 'All My Days' });
    await within(shortPane).findByText('Original key');
    expect(within(shortPane).queryByTitle('All My Days on YouTube')).toBeNull();
  });

  it('never shows one song’s late answers under another song’s title', async () => {
    const songA = deferred<SongAnswer>();
    const songB = deferred<SongAnswer>();
    const histA = deferred<SongHistoryAnswer>();
    const histB = deferred<SongHistoryAnswer>();
    const loaders = makeLoaders(true, {
      song: (id) => (id === 1001 ? songA.promise : songB.promise),
      history: (id) => (id === 1001 ? histA.promise : histB.promise),
    });
    render(<SongsScreen loaders={loaders} now={FIXTURE_NOW} />);
    await listed();

    // Open song A, let it render, open Sung (histA in flight), then switch to song B.
    fireEvent.click(screen.getByRole('button', { name: 'All My Days' }));
    const pane = screen.getByRole('dialog', { name: 'All My Days' });
    await act(async () => {
      songA.resolve({ ok: true, canEdit: true, song: { ...SAMPLE_SONG, title: 'All My Days', ccli: '9999999' } });
    });
    fireEvent.click(await within(pane).findByRole('button', { name: /Sung/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Anchor Deep' }));

    // Resolve song A's history LATE — must NOT show under Anchor Deep.
    await act(async () => {
      histA.resolve({ ok: true, history: { ...SAMPLE_HISTORY, unrecorded: 42 } });
    });
    const paneB = screen.getByRole('dialog', { name: 'Anchor Deep' });
    expect(paneB).not.toHaveTextContent('9999999');
    expect(paneB).not.toHaveTextContent('42 older services');
    expect(within(paneB).getByRole('heading', { name: 'Anchor Deep' })).toBeInTheDocument();

    // Resolve song B — shows cleanly, with Sung closed again. Opening Sung loads histB, never histA.
    await act(async () => {
      songB.resolve({ ok: true, canEdit: true, song: { ...SAMPLE_SONG, id: 1002, title: 'Anchor Deep', ccli: '7098821' } });
    });
    expect(await within(paneB).findByText('7098821')).toBeInTheDocument();
    const sungB = within(paneB).getByRole('button', { name: /Sung/ });
    expect(sungB).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(sungB);
    await act(async () => {
      histB.resolve({ ok: true, history: { ...SAMPLE_HISTORY, unrecorded: 3 } });
    });
    expect(await within(paneB).findByText(/3 older services/)).toBeInTheDocument();
    expect(paneB).not.toHaveTextContent('42 older services');

    // Late song detail: switching rapidly from C to D drops C's late answer.
    const songC = deferred<SongAnswer>();
    const songD = deferred<SongAnswer>();
    cleanup();
    window.history.replaceState(null, '', '/songs');
    render(
      <SongsScreen
        loaders={makeLoaders(true, { song: (id) => (id === 1001 ? songC.promise : songD.promise) })}
        now={FIXTURE_NOW}
      />,
    );
    await listed();
    fireEvent.click(screen.getByRole('button', { name: 'All My Days' }));
    fireEvent.click(screen.getByRole('button', { name: 'Anchor Deep' }));
    await act(async () => {
      songC.resolve({ ok: true, canEdit: true, song: { ...SAMPLE_SONG, id: 1001, title: 'All My Days', ccli: '8888888' } });
    });
    const paneD = screen.getByRole('dialog', { name: 'Anchor Deep' });
    expect(paneD).not.toHaveTextContent('8888888');
    expect(within(paneD).getByRole('heading', { name: 'Anchor Deep' })).toBeInTheDocument();
    await act(async () => {
      songD.resolve({ ok: true, canEdit: true, song: { ...SAMPLE_SONG, id: 1002, title: 'Anchor Deep', ccli: '7098821' } });
    });
    expect(await within(paneD).findByText('7098821')).toBeInTheDocument();
  });

  it('moves focus into the window and back to the row it came from, on Close and on Escape', async () => {
    render(<SongsScreen loaders={makeLoaders()} now={FIXTURE_NOW} />);
    await listed();
    for (const title of ['All My Days', 'Anchor Deep']) {
      fireEvent.click(screen.getByRole('button', { name: title }));
      expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
      if (title === 'Anchor Deep') fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      else fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.getByRole('button', { name: title })).toHaveFocus();
    }

    // Filter the row away, then close: no error and no crash.
    fireEvent.click(screen.getByRole('button', { name: 'All My Days' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find songs' }), { target: { value: 'anchor' } });
    expect(screen.queryByRole('button', { name: 'All My Days' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('keeps the focus on the way out when the window becomes a page and back', async () => {
    const resize = windowOfWidth(1440);
    render(<SongsScreen loaders={makeLoaders()} now={FIXTURE_NOW} />);
    await listed();
    fireEvent.click(screen.getByRole('button', { name: 'All My Days' }));
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    act(() => resize(899));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(screen.getByRole('complementary', { name: 'All My Days' })).getByRole('button', { name: 'Back to Songs' })).toHaveFocus();
    act(() => resize(900));
    expect(within(screen.getByRole('dialog', { name: 'All My Days' })).getByRole('button', { name: 'Close' })).toHaveFocus();
  });

  it('under 900 is a page in its own order: Back takes the focus, and Escape leaves it when nothing above takes it', async () => {
    windowOfWidth(820);
    const { unmount } = render(<SongsScreen loaders={makeLoaders(true, { song: async () => ({ ok: true, canEdit: true, song: SAMPLE_SONG }) })} now={FIXTURE_NOW} />);
    await listed();
    fireEvent.click(screen.getByRole('button', { name: 'All My Days' }));
    const page = screen.getByRole('complementary', { name: 'All My Days' });
    expect(within(page).getByRole('heading', { level: 1 })).toHaveTextContent('All My Days');
    expect(within(page).getByRole('button', { name: 'Back to Songs' })).toHaveFocus();
    await within(page).findByText('Original key');
    inOrder([
      page.querySelector('.sg-facts'),
      page.querySelector('.sg-themes'),
      page.querySelector('.sg-files'),
      page.querySelector('.sg-sung-b'),
      within(page).getByRole('heading', { name: 'Lyrics' }),
      within(page).getByRole('heading', { name: 'Video' }),
      page.querySelector('.sg-foot'),
    ]);

    const back = jest.spyOn(window.history, 'back');
    const above = document.body.appendChild(document.createElement('div'));
    above.setAttribute('role', 'dialog');
    fireEvent.keyDown(document, { key: 'Escape' });
    above.setAttribute('role', 'menu');
    fireEvent.keyDown(document, { key: 'Escape' });
    above.remove();
    const handled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
    handled.preventDefault();
    document.dispatchEvent(handled);
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    expect(screen.getByRole('button', { name: 'All My Days' })).toHaveFocus();
    unmount();

    // Its own link takes no focus, also when late answers arrive.
    window.history.replaceState(null, '', '/songs?song=1001');
    const late = deferred<SongAnswer>();
    render(<SongsScreen loaders={makeLoaders(true, { song: () => late.promise })} now={FIXTURE_NOW} />);
    await listed();
    expect(document.body).toHaveFocus();
    await act(async () => late.resolve({ ok: true, canEdit: true, song: SAMPLE_SONG }));
    expect(document.body).toHaveFocus();
  });
});
