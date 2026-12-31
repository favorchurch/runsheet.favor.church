'use client';

import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import type { LibraryAnswer, LibrarySong, LibraryWordsAnswer, SongUsageAnswer, SongUsageSummary } from '@/lib/v3/songs/types';
import { OfflineStrip } from '@/v3/roster/OfflineStrip';
import { useOnline } from '@/v3/services/useOnline';
import { PageHeader } from '@/v3/shell/PageHeader';
import { restoreScroll } from '@/v3/shell/scrollMemory';
import { Button, MiniLoading, Note } from '@/v3/ui';
import { SongList } from './SongList';
import { SongPaneBar } from './SongPaneBar';
import { SongsTools } from './SongsTools';
import { useAnswer } from './useAnswer';
import { useSongsAddress } from './useSongsAddress';
import {
  allowedAddress,
  appliedSort,
  CLEARED,
  EMPTY_ADDRESS,
  emptyMessage,
  facetsOf,
  isFiltering,
  searchIndex,
  visibleSongs,
  type SongSort,
} from './view';

/** What the screen reads: the actions of the app, or a fixture's made-up songs. */
export interface SongsLoaders {
  library: () => Promise<LibraryAnswer>;
  words: () => Promise<LibraryWordsAnswer>;
  usage: () => Promise<SongUsageAnswer>;
}

/** What the slot for the open song is given. */
export interface OpenSong {
  songId: number;
  /** The song's row. Absent when the library this person gets does not hold it. */
  song: LibrarySong | undefined;
  canEdit: boolean;
  online: boolean;
  /** The list's numbers, so the open song does not read them again. */
  usage: 'loading' | 'failed' | 'ready';
  summary: SongUsageSummary | undefined;
  onClose: () => void;
}

export interface SongsScreenProps {
  loaders: SongsLoaders;
  /** The open song: its page under 1180, the panel beside the list from 1180. */
  renderSong?: (open: OpenSong) => ReactNode;
  /** Fixtures: force the connection state; otherwise the browser's. */
  online?: boolean;
  /** Fixtures: the clock. */
  now?: Date;
}

const SUB = 'One library for every campus';
/** A song opens beside the list from here, and as a page of its own under it. */
const BESIDE = '(min-width: 1180px)';
const PHONE = '(max-width: 599px)';

const media = (query: string) => (typeof window.matchMedia === 'function' ? window.matchMedia(query) : null);

function usePhone(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = media(PHONE);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    () => media(PHONE)?.matches ?? false,
    () => false,
  );
}

const besideTheList = () => media(BESIDE)?.matches ?? true;

/**
 * Under 1180 an open song takes the list's place. It opens at its top, and closing it, by any way,
 * puts the list back where it was left.
 */
function useListPlace(songId: number | null) {
  const left = useRef(0);
  const wasOpen = useRef(false);
  const remember = useCallback(() => {
    if (!new URLSearchParams(window.location.search).has('song')) left.current = window.scrollY;
  }, []);
  useLayoutEffect(() => {
    const open = songId !== null;
    const before = wasOpen.current;
    wasOpen.current = open;
    if (besideTheList()) return;
    if (open) window.scrollTo(0, 0);
    else if (before && left.current > 0) return restoreScroll(left.current);
  }, [songId]);
  return remember;
}

/** "9:41AM" */
const clock = (at: Date) => at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '');

function Frame({ online, loadedAt, sub, children }: { online: boolean; loadedAt?: string; sub: string; children: ReactNode }) {
  return (
    <>
      {online ? null : <OfflineStrip loadedAt={loadedAt} />}
      <PageHeader title="Songs" sub={sub} />
      <div className="v3-page v3-svcs sg-page">{children}</div>
    </>
  );
}

const LOADING = <MiniLoading label="Loading songs" rows={8} />;

/** The page bar and the tools line, with one loading line where the list will be. */
function Waiting() {
  return (
    <>
      <SongsTools address={EMPTY_ADDRESS} onChange={() => undefined} facets={facetsOf([])} canEdit={false} waiting />
      {LOADING}
    </>
  );
}

/** The Songs route's own loading state. */
export function SongsPending() {
  return (
    <Frame online sub={SUB}>
      <Waiting />
    </Frame>
  );
}

/**
 * Songs (issue 669): one library for every campus, with Find, Key, Tempo, Theme and Sort, and for
 * people who can edit runsheets Missing and Archived. The list shows as soon as the library is read;
 * Last sung and Sung arrive after it.
 */
export function SongsScreen({ loaders, renderSong, online: forcedOnline, now }: SongsScreenProps) {
  const online = useOnline(forcedOnline);
  const phone = usePhone();
  const { address: asked, change, closeSong } = useSongsAddress();
  const [attempt, setAttempt] = useState(0);

  const library = useAnswer(loaders.library, attempt);
  const songs = library?.ok ? library.songs : undefined;
  const canEdit = library?.ok ? library.canEdit : false;
  const address = useMemo(() => allowedAddress(asked, canEdit), [asked, canEdit]);
  const usageAnswer = useAnswer(songs ? loaders.usage : null, attempt);
  const usage = usageAnswer?.ok ? usageAnswer.usage : undefined;
  const usageFailed = usageAnswer !== undefined && !usage;
  // The lyrics are only for Find, so they are asked for when something is typed.
  const finding = Boolean(address.find.trim());
  const wordsAnswer = useAnswer(songs && finding ? loaders.words : null, attempt);
  const words = wordsAnswer?.ok ? wordsAnswer.words : undefined;

  const index = useMemo(() => searchIndex(songs ?? [], words), [songs, words]);
  const facets = useMemo(() => facetsOf(songs ?? []), [songs]);
  const rows = useMemo(() => visibleSongs(songs ?? [], address, index, usage), [songs, address, index, usage]);
  const total = useMemo(() => (songs ?? []).filter((song) => !song.archived).length, [songs]);
  const loadedAt = useMemo(() => (songs ? clock(now ?? new Date()) : undefined), [songs, now]);
  const year = (now ?? new Date()).getFullYear();

  const remember = useListPlace(asked.song);
  const openSong = useCallback(
    (songId: number) => {
      remember();
      change({ song: songId });
    },
    [remember, change],
  );
  const sortBy = useCallback((sort: SongSort) => change({ sort }), [change]);

  const sub = songs ? `${total} ${total === 1 ? 'song' : 'songs'} · one library for every campus` : SUB;

  let body: ReactNode;
  if (library === undefined) body = <Waiting />;
  else if (!library?.ok) {
    body = (
      <div className="v3-svcs-err" role="alert">
        <Note tone="bad">
          {library?.error === SIGNED_OUT_MESSAGE ? (
            <span>{library.error}</span>
          ) : (
            <span>
              <b>Could not load the songs.</b> Check your connection and try again.
            </span>
          )}
        </Note>
        <Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
      </div>
    );
  } else {
    let list: ReactNode;
    if (rows.length > 0) {
      list = (
        <SongList
          songs={rows}
          usage={usage}
          selected={address.song}
          sort={appliedSort(address.sort, usage)}
          onSort={sortBy}
          onOpen={openSong}
          canEdit={canEdit}
          narrow={phone}
          year={year}
        />
      );
    } else if (finding && wordsAnswer === undefined) {
      // A song may still be found by its lyrics.
      list = LOADING;
    } else {
      list = (
        <div className="v3-svcs-empty">
          {isFiltering(address) ? (
            <>
              <p className="v3-b">{emptyMessage(address)}</p>
              <Button variant="quiet" className="v3-fl-clear" onClick={() => change(CLEARED)}>
                Clear filter
              </Button>
            </>
          ) : (
            <>
              <p className="v3-b">No songs yet.</p>
              <p className="v3-small v3-muted">Songs your team adds appear here.</p>
            </>
          )}
        </div>
      );
    }
    body = (
      <>
        <SongsTools address={address} onChange={change} facets={facets} canEdit={canEdit} />
        {usageFailed ? (
          <div className="sg-note" role="status">
            <Note tone="warn">Could not load when songs were sung.</Note>
          </div>
        ) : null}
        {finding && wordsAnswer !== undefined && !words ? (
          <div className="sg-note" role="status">
            <Note tone="warn">Could not search the lyrics.</Note>
          </div>
        ) : null}
        {list}
      </>
    );
  }

  const open = songs?.find((song) => song.id === address.song);

  return (
    <>
      <Frame online={online} loadedAt={loadedAt} sub={sub}>
        {body}
      </Frame>
      {/* Under 1180 the song takes the screen: until the library is read, its loading and error states keep it. */}
      {address.song !== null && songs ? (
        <aside className="sg-pane" aria-label={open?.title ?? 'Song'}>
          {renderSong ? (
            renderSong({
              songId: address.song,
              song: open,
              canEdit,
              online,
              usage: usage ? 'ready' : usageFailed ? 'failed' : 'loading',
              summary: usage?.[address.song],
              onClose: closeSong,
            })
          ) : (
            <SongPaneBar title={open?.title ?? 'Song'} onClose={closeSong} />
          )}
        </aside>
      ) : null}
    </>
  );
}
