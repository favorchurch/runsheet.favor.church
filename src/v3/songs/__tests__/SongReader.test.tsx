/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import type { SongAnswer, SongHistory, SongHistoryAnswer, SongPage, SongUsageAnswer } from '@/lib/v3/songs/types';
import { FIXTURE_NOW, fixtureHistory, fixtureLibrary, fixtureSong, fixtureUsage, fixtureWords } from '../fixtures/data';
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
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: jest.fn().mockImplementation((query: string) => ({
      matches: query.includes('1180px'),
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    })),
  });
});

afterEach(cleanup);

describe('one song reader', () => {
  it('renders sections in order, keeps keys distinct, sanitizes links and lyrics as text, and defers YouTube', async () => {
    window.history.replaceState(null, '', '/songs?song=1001');
    const loaders = makeLoaders(true, {
      song: async () => ({ ok: true, canEdit: true, song: SAMPLE_SONG }),
      usage: never,
    });
    render(<SongsScreen loaders={loaders} now={FIXTURE_NOW} />);
    const pane = await screen.findByRole('complementary', { name: 'All My Days' });
    await within(pane).findByText('Original key');

    // Facts, lyrics and video show without waiting for usage or history.
    expect(loaders.history).not.toHaveBeenCalled();
    const body = pane.querySelector('.sg-body')!;
    const order = [
      body.querySelector('.sg-facts'),
      body.querySelector('.sg-themes'),
      body.querySelector('.sg-files'),
      body.querySelector('.sg-sung-b'),
      within(pane).getByRole('heading', { name: 'Lyrics' }),
      within(pane).getByRole('heading', { name: 'Video' }),
      body.querySelector('.sg-foot'),
    ];
    for (let i = 0; i < order.length - 1; i += 1) {
      expect(order[i]).not.toBeNull();
      expect(order[i]!.compareDocumentPosition(order[i + 1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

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
    const pane = await screen.findByRole('complementary', { name: 'All My Days' });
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
    const pane = await screen.findByRole('complementary', { name: 'All My Days' });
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
    const pane = await screen.findByRole('complementary', { name: 'All My Days' });
    const sungBtn = await within(pane).findByRole('button', { name: /number not loaded/ });
    fireEvent.click(sungBtn);
    expect(loaders.history).toHaveBeenCalledTimes(1);
    expect(await within(pane).findByText('Coming')).toBeInTheDocument();
    unmount();

    // Never sung and not planned: Rest in This (1024).
    window.history.replaceState(null, '', '/songs?song=1024');
    render(<SongsScreen loaders={makeLoaders()} now={FIXTURE_NOW} />);
    const emptyPane = await screen.findByRole('complementary', { name: 'Rest in This' });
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
    const pane = await screen.findByRole('complementary', { name: 'All My Days' });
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
    const missingPane = await screen.findByRole('complementary');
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
    const comingPane = await screen.findByRole('complementary', { name: 'All My Days' });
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
    const pane = await screen.findByRole('complementary', { name: 'All My Days' });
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
    const pane = await screen.findByRole('complementary', { name: 'All My Days' });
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
    const mobilePane = await screen.findByRole('complementary', { name: 'All My Days' });
    expect(await within(mobilePane).findByTitle('All My Days on YouTube')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/M7lc1UVf-VE');
  });

  it('says an archived song is archived without date or author, even for a reader via link', async () => {
    window.history.replaceState(null, '', '/songs?song=1004');
    render(<SongsScreen loaders={makeLoaders(false)} now={FIXTURE_NOW} />);
    const pane = await screen.findByRole('complementary', { name: 'Come and See' });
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
    const pane = await screen.findByRole('complementary', { name: 'All My Days' });
    await within(pane).findByText('Original key');
    expect(loaders.song).toHaveBeenCalledTimes(1);
    expect(loaders.song).toHaveBeenCalledWith(1001);
    expect(await within(pane).findByTitle('All My Days on YouTube')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/a');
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
    const shortPane = await screen.findByRole('complementary', { name: 'All My Days' });
    await within(shortPane).findByText('Original key');
    expect(await within(shortPane).findByTitle('All My Days on YouTube')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/short');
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
    const pane = screen.getByRole('complementary', { name: 'All My Days' });
    await act(async () => {
      songA.resolve({ ok: true, canEdit: true, song: { ...SAMPLE_SONG, title: 'All My Days', ccli: '9999999' } });
    });
    fireEvent.click(await within(pane).findByRole('button', { name: /Sung/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Anchor Deep' }));

    // Resolve song A's history LATE — must NOT show under Anchor Deep.
    await act(async () => {
      histA.resolve({ ok: true, history: { ...SAMPLE_HISTORY, unrecorded: 42 } });
    });
    const paneB = screen.getByRole('complementary', { name: 'Anchor Deep' });
    expect(paneB).not.toHaveTextContent('9999999');
    expect(paneB).not.toHaveTextContent('42 older services');
    expect(within(paneB).getByRole('heading', { level: 1 })).toHaveTextContent('Anchor Deep');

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
    const paneD = screen.getByRole('complementary', { name: 'Anchor Deep' });
    expect(paneD).not.toHaveTextContent('8888888');
    expect(within(paneD).getByRole('heading', { level: 1 })).toHaveTextContent('Anchor Deep');
    await act(async () => {
      songD.resolve({ ok: true, canEdit: true, song: { ...SAMPLE_SONG, id: 1002, title: 'Anchor Deep', ccli: '7098821' } });
    });
    expect(await within(paneD).findByText('7098821')).toBeInTheDocument();
  });

  it('moves focus into the song and back on Close/Escape, respects open menus, handles resize/gone row, and never steals focus on direct link', async () => {
    const mediaListeners: Array<(event: MediaQueryListEvent) => void> = [];
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: jest.fn().mockImplementation((query: string) => ({
        matches: query.includes('1180px'),
        media: query,
        addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
          if (query.includes('1180px')) mediaListeners.push(listener);
        },
        removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => {
          const idx = mediaListeners.indexOf(listener);
          if (idx >= 0) mediaListeners.splice(idx, 1);
        },
      })),
    });

    const songD = deferred<SongAnswer>();
    const loaders = makeLoaders(true, { song: () => songD.promise });
    const { unmount } = render(<SongsScreen loaders={loaders} now={FIXTURE_NOW} />);
    await listed();

    const rowBtn = screen.getByRole('button', { name: 'All My Days' });
    rowBtn.focus();
    fireEvent.click(rowBtn);
    const pane = screen.getByRole('complementary', { name: 'All My Days' });
    expect(within(pane).getByRole('button', { name: 'Close' })).toHaveFocus();

    // Resizing below 1180px transfers focus from hidden Close to visible Back.
    act(() => {
      for (const listener of [...mediaListeners]) listener({ matches: false } as MediaQueryListEvent);
    });
    expect(within(pane).getByRole('button', { name: 'Back to Songs' })).toHaveFocus();
    act(() => {
      for (const listener of [...mediaListeners]) listener({ matches: true } as MediaQueryListEvent);
    });
    expect(within(pane).getByRole('button', { name: 'Close' })).toHaveFocus();

    // Re-activating the already-open row moves focus back into the pane.
    rowBtn.focus();
    fireEvent.click(rowBtn);
    expect(within(pane).getByRole('button', { name: 'Close' })).toHaveFocus();

    // An open menu, open dialog, or defaultPrevented Escape must NOT close the song pane.
    const backSpy = jest.spyOn(window.history, 'back');
    try {
      fireEvent.click(screen.getByRole('button', { name: /^Key$/ }));
      expect(screen.getByRole('menu')).toBeInTheDocument();
      // Dispatch directly on document so Menu's stopPropagation does not mask SongsScreen's own guard.
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(backSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('complementary', { name: 'All My Days' })).toBeInTheDocument();
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
      expect(screen.queryByRole('menu')).toBeNull();
      expect(backSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('complementary', { name: 'All My Days' })).toBeInTheDocument();
      const fakeDialog = document.createElement('div');
      fakeDialog.setAttribute('role', 'dialog');
      document.body.appendChild(fakeDialog);
      try {
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(backSpy).not.toHaveBeenCalled();
        expect(screen.getByRole('complementary', { name: 'All My Days' })).toBeInTheDocument();
      } finally {
        fakeDialog.remove();
      }
      const cancelled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
      cancelled.preventDefault();
      document.dispatchEvent(cancelled);
      expect(backSpy).not.toHaveBeenCalled();
      expect(screen.getByRole('complementary', { name: 'All My Days' })).toBeInTheDocument();
    } finally {
      backSpy.mockRestore();
    }

    // Switching from A to B and closing returns focus to B, not A.
    fireEvent.click(screen.getByRole('button', { name: 'Anchor Deep' }));
    expect(screen.getByRole('complementary', { name: 'Anchor Deep' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    expect(screen.getByRole('button', { name: 'Anchor Deep' })).toHaveFocus();

    // Opening A again and closing with Escape returns focus to A.
    fireEvent.click(screen.getByRole('button', { name: 'All My Days' }));
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    expect(screen.getByRole('button', { name: 'All My Days' })).toHaveFocus();

    // Open again, filter the row away, then close: no error and no crash.
    fireEvent.click(screen.getByRole('button', { name: 'All My Days' }));
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find songs' }), { target: { value: 'anchor' } });
    expect(screen.queryByRole('button', { name: 'All My Days' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    unmount();

    // Narrow viewport (< 1180px): opening focuses Back to Songs, closing returns to the row.
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: jest.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
      })),
    });
    render(<SongsScreen loaders={makeLoaders()} now={FIXTURE_NOW} />);
    await listed();
    const narrowRow = screen.getByRole('button', { name: 'All My Days' });
    fireEvent.click(narrowRow);
    const narrowPane = screen.getByRole('complementary', { name: 'All My Days' });
    expect(within(narrowPane).getByRole('button', { name: 'Back to Songs' })).toHaveFocus();
    fireEvent.click(within(narrowPane).getByRole('button', { name: 'Back to Songs' }));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    expect(screen.getByRole('button', { name: 'All My Days' })).toHaveFocus();
    cleanup();

    // Loading a direct link does not steal focus on initial load or when late answers arrive.
    window.history.replaceState(null, '', '/songs?song=1001');
    const lateSong = deferred<SongAnswer>();
    render(<SongsScreen loaders={makeLoaders(true, { song: () => lateSong.promise })} now={FIXTURE_NOW} />);
    await listed();
    expect(document.activeElement).toBe(document.body);
    expect(screen.queryByRole('button', { name: 'Close' })).not.toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Back to Songs' })).not.toHaveFocus();
    const searchBox = screen.getByRole('searchbox', { name: 'Find songs' });
    searchBox.focus();
    await act(async () => {
      lateSong.resolve({ ok: true, canEdit: true, song: SAMPLE_SONG });
    });
    expect(searchBox).toHaveFocus();
  });
});
