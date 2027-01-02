'use client';

import { usePathname } from 'next/navigation';
import { Suspense, use, useEffect, useLayoutEffect, useState } from 'react';
import { SongSheet } from '@/v3/actions/SongSheet';
import { AppShell } from '@/v3/shell/AppShell';
import { PageHeader } from '@/v3/shell/PageHeader';
import { useShellLiveNavScope } from '@/v3/shell/ShellContext';
import type { ReadLiveNav } from '@/v3/shell/liveNavigation';
import type { ShellUser } from '@/v3/shell/shellUser';
import { SongsPending, SongsScreen, type SongsLoaders, type SongsScreenProps } from '../SongsScreen';
import {
  FIXTURE_NOW,
  fixtureArtists,
  fixtureEditing,
  fixtureHistory,
  fixturePage,
  fixturePageUsage,
  fixtureSong,
  fixtureSongDetails,
  manyLibrary,
  mockLibrary,
  pagedLibrary,
  writtenLibrary,
  type MadeLibrary,
} from './data';
import '@/v3/shell/shell.css';
import '@/v3/workspace/workspace.css';
import '@/v3/roster/roster.css';
import '@/v3/services/services.css';
import '@/v3/actions/actions.css';
import '../library.css';

const ADMIN: ShellUser = { name: 'Mara Santos', initials: 'MS', campus: 'Manila' };
const EDITOR: ShellUser = { name: 'Jo Reyes', initials: 'JR', campus: 'Manila' };
const READER: ShellUser = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila' };

/** A save takes a moment, so that Saving is seen. */
const SAVE_MS = 400;

const never = () => new Promise<never>(() => undefined);

function loaders(
  canEdit: boolean,
  over: Partial<SongsLoaders> = {},
  made: MadeLibrary = mockLibrary(),
  saving: Parameters<typeof fixtureEditing>[0] = {},
): SongsLoaders {
  const editing = fixtureEditing({ ms: SAVE_MS, made, ...saving });
  /** With what was saved on this screen since it was opened. */
  const held = () => (canEdit ? editing.library(made) : made);
  return {
    page: async (query) => fixturePage(canEdit, query, held()),
    artists: async (query) => fixtureArtists(query, held()),
    usage: async (ids) => fixturePageUsage(ids, held()),
    song: async (songId) => {
      const song = fixtureSong(songId, canEdit);
      return song ? { ok: true, canEdit, song } : { ok: false, error: 'Not found.', notFound: true };
    },
    history: async (songId) => {
      const history = fixtureHistory(songId);
      return history ? { ok: true, history } : { ok: false, error: 'Not found.', notFound: true };
    },
    ...(canEdit ? { editing } : {}),
    ...over,
  };
}

const EDITS = loaders(true);
const READS = loaders(false);
const LOADING = loaders(true, { page: never });
const FAILED = loaders(true, { page: async () => ({ ok: false, error: 'Could not load songs from Rock. Try again.' }) });
const EMPTY = loaders(true, {}, { songs: [], words: {}, usage: {} });
const USAGE_LOADING = loaders(true, { usage: never });
const USAGE_FAILED = loaders(true, { usage: async () => ({ ok: false, error: 'Could not load songs from Rock. Try again.' }) });
const HISTORY_LOADING = loaders(true, { history: never });
const HISTORY_FAILED = loaders(true, {
  history: async () => ({ ok: false, error: 'Could not load where this song was sung. Try again.' }),
});
const SONG_FAILED = loaders(true, { song: async () => ({ ok: false, error: 'Could not load this song. Try again.' }) });
const FIVE_HUNDRED = loaders(true, {}, manyLibrary(500));
const PAGES = loaders(true, {}, pagedLibrary());
const WRITTEN = loaders(true, {}, writtenLibrary());
const ARTISTS_FAILED = loaders(true, { artists: async () => ({ ok: false, error: 'Could not load songs from Rock. Try again.' }) });

const NOT_SAVED = loaders(true, {}, mockLibrary(), { lost: 1 });
const CHANGED_MEANWHILE = loaders(true, {}, mockLibrary(), { other: { key: 'A', bpm: '96' } });

/** A service running all of today, so the live Runsheet tab shows on Songs as on every screen. */
const runningService: ReadLiveNav = async () => [
  {
    id: 5101,
    name: 'MNL 10 AM',
    title: 'Sunday Service',
    dateKey: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()),
    timeZone: 'Asia/Manila',
    campusName: 'Manila',
    window: { start: 0, end: 24 * 60 },
  },
];

interface SceneProps {
  user?: ShellUser;
  data?: SongsLoaders;
  /** The view the scene opens on, unless the address already holds one. */
  view?: string;
  online?: boolean;
  live?: boolean;
  initialSungOpen?: boolean;
  typed?: SongsScreenProps['typed'];
}

function Scene({ user = ADMIN, data = EDITS, view, online, live = false, initialSungOpen = false, typed }: SceneProps) {
  // Before the screen reads its address, which it does in an effect.
  useLayoutEffect(() => {
    if (view && !window.location.search) window.history.replaceState(window.history.state, '', `${window.location.pathname}?${view}`);
  }, [view]);
  return (
    <AppShell user={user} rosterCount={1} current="songs" readLiveNav={live ? runningService : undefined} homeCampus={live ? 'MNL' : null}>
      <SongsScreen loaders={data} online={online} now={FIXTURE_NOW} initialSungOpen={initialSungOpen} typed={typed} />
    </AppShell>
  );
}

/** How long the page's loading state stands in the scene below. */
const REFRESH_MS = 400;

function Until({ read }: { read: Promise<void> | null }) {
  if (read) use(read);
  return null;
}

/** The list under the route's own loading state, as when the app router reads the page again: at a `fixture:refresh` event. */
function RefreshScene() {
  const [read, setRead] = useState<Promise<void> | null>(null);
  useEffect(() => {
    const refresh = () => setRead(new Promise((done) => setTimeout(done, REFRESH_MS)));
    window.addEventListener('fixture:refresh', refresh);
    return () => window.removeEventListener('fixture:refresh', refresh);
  }, []);
  return (
    <AppShell user={ADMIN} rosterCount={1} current="songs" homeCampus={null}>
      <Suspense fallback={<SongsPending />}>
        <Until read={read} />
        <SongsScreen loaders={PAGES} now={FIXTURE_NOW} />
      </Suspense>
    </AppShell>
  );
}

/** What the real service route does: the open service names itself to the shell. */
function NamesService({ id }: { id: number }) {
  useShellLiveNavScope(usePathname() ?? '', 'MNL', id);
  return <PageHeader title="Sunday Service" sub="MNL 10 AM" />;
}

/** An open service, for the five tabs with Runsheet last and marked. Running when `live`. */
function OpenService({ live = false }: { live?: boolean }) {
  return (
    <AppShell user={ADMIN} rosterCount={1} readLiveNav={live ? runningService : async () => []}>
      <NamesService id={5101} />
    </AppShell>
  );
}

function ServiceSongSheetScene({ songId, archived = false }: { songId: number; archived?: boolean }) {
  const details = fixtureSongDetails(songId);
  return (
    <AppShell user={ADMIN} rosterCount={1} current="songs">
      <SongsScreen loaders={EDITS} now={FIXTURE_NOW} />
      <SongSheet
        songId={songId}
        title={details?.title ?? 'Song'}
        songKey={details?.key}
        bpm={details?.bpm}
        api={{ loadSong: async () => ({ success: true, song: details }) }}
        onClose={() => undefined}
        libraryHref={`/songs?song=${songId}`}
        archived={archived}
      />
    </AppShell>
  );
}

export const ServiceOpen = () => <OpenService />;
export const ServiceOpenLive = () => <OpenService live />;
export const Library = () => <Scene />;
export const LibraryEditor = () => <Scene user={EDITOR} />;
export const LibraryReader = () => <Scene user={READER} data={READS} />;
export const LibraryMissingKey = () => <Scene view="missing=original+key" />;
export const LibraryKeyGLastSung = () => <Scene view="key=G&sort=last" />;
export const LibraryArchived = () => <Scene view="archived=1" />;
export const LibraryNothingFound = () => <Scene view="find=zzz" />;
export const LibraryLoading = () => <Scene data={LOADING} />;
export const LibraryError = () => <Scene data={FAILED} />;
export const LibraryEmpty = () => <Scene data={EMPTY} />;
export const LibraryOffline = () => <Scene online={false} />;
export const LibraryLive = () => <Scene live />;
export const LibraryUsageLoading = () => <Scene data={USAGE_LOADING} />;
export const LibraryUsageError = () => <Scene data={USAGE_FAILED} />;
export const LibraryFiveHundred = () => <Scene data={FIVE_HUNDRED} />;
export const LibraryPages = () => <Scene data={PAGES} />;
export const LibraryRefresh = () => <RefreshScene />;
export const Artists = () => <Scene data={WRITTEN} view="view=songwriters" />;
export const ArtistsError = () => <Scene data={ARTISTS_FAILED} view="view=songwriters" />;

export const SongAdmin = () => <Scene view="song=1001" />;
export const SongEditor = () => <Scene user={EDITOR} view="song=1001" />;
export const SongReaderScene = () => <Scene user={READER} data={READS} view="song=1001" />;
export const SongArchived = () => <Scene view="song=1004" />;
export const SongReaderArchived = () => <Scene user={READER} data={READS} view="song=1004" />;
export const SongLong = () => <Scene view="song=1030" />;
export const SongEmpty = () => <Scene view="song=1024" />;
export const SongOffline = () => <Scene view="song=1001" online={false} />;
export const SongCountLoading = () => <Scene data={USAGE_LOADING} view="song=1001" />;
export const SongCountError = () => <Scene data={USAGE_FAILED} view="song=1001" />;
export const SongHistoryOpen = () => <Scene view="song=1001" initialSungOpen />;
export const SongHistoryLoading = () => <Scene data={HISTORY_LOADING} view="song=1001" initialSungOpen />;
export const SongHistoryError = () => <Scene data={HISTORY_FAILED} view="song=1001" initialSungOpen />;
export const SongError = () => <Scene data={SONG_FAILED} view="song=1001" />;
export const Edit = () => <Scene view="song=1002&edit=1" />;
/** With a change typed already: Cancel, Back or a tab asks. */
export const EditLeave = () => <Scene view="song=1002&edit=1" typed={{ title: 'Anchor Deep x' }} />;
export const EditCheck = () => <Scene view="song=1001&edit=1" typed={{ title: '', bpm: '7200', youtubeUrl: 'youtube.example/watch' }} />;
export const EditNotSaved = () => <Scene data={NOT_SAVED} view="song=1002&edit=1" />;
export const EditConflict = () => <Scene data={CHANGED_MEANWHILE} view="song=1002&edit=1" />;
export const EditOffline = () => <Scene view="song=1002&edit=1" online={false} />;
export const NewSong = () => <Scene view="new=1" />;
export const ServiceSongSheet = () => <ServiceSongSheetScene songId={1001} />;
export const ServiceSongSheetArchived = () => <ServiceSongSheetScene songId={1004} archived />;
