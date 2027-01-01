'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import { lyricWords } from '@/lib/v3/songs/library';
import type {
  LibraryAnswer,
  LibrarySong,
  LibraryWordsAnswer,
  SongAnswer,
  SongHistoryAnswer,
  SongPage,
  SongUsageAnswer,
  SongUsageSummary,
} from '@/lib/v3/songs/types';
import { askToLeave } from '@/v3/draft/leave';
import { OfflineStrip } from '@/v3/roster/OfflineStrip';
import { useOnline } from '@/v3/services/useOnline';
import { PageHeader } from '@/v3/shell/PageHeader';
import { restoreScroll } from '@/v3/shell/scrollMemory';
import { Button, MiniLoading, Note, Toast } from '@/v3/ui';
import { SongForm, type SongEditing, type SongFormProps } from './edit/SongForm';
import { SongList } from './SongList';
import { SongPaneBar } from './SongPaneBar';
import { SongReader } from './SongReader';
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
  forEveryone,
  isFiltering,
  searchIndex,
  visibleSongs,
  withSaved,
  type SongSort,
} from './view';

/** What the screen reads: the actions of the app, or a fixture's made-up songs. */
export interface SongsLoaders {
  library: () => Promise<LibraryAnswer>;
  words: () => Promise<LibraryWordsAnswer>;
  usage: () => Promise<SongUsageAnswer>;
  song?: (songId: number) => Promise<SongAnswer>;
  history?: (songId: number) => Promise<SongHistoryAnswer>;
  /** Without it nobody can change a song here. */
  editing?: SongEditing;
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
  /** What was read before, when this changes, is read again. */
  version: string;
  /** The song as the person just saved it: there is nothing to read. */
  saved?: SongPage;
  /** Songs as they were read last, shown while they are read again. */
  pages?: Map<number, SongPage>;
  onClose: () => void;
  /** Opens the form. Absent for a person who cannot edit this song. */
  onEdit?: () => void;
}

export interface SongsScreenProps {
  loaders: SongsLoaders;
  /**
   * Whose read and with which access. When it changes everything is read again. What only the earlier access
   * gave goes at once; the rest stays in place until the answer is in, with a form and a playing video.
   */
  access?: string;
  /** The open song: its page under 1180, the panel beside the list from 1180. */
  renderSong?: (open: OpenSong) => ReactNode;
  /** Fixtures: open the Sung section on the first song shown. */
  initialSungOpen?: boolean;
  /** Fixtures: changes typed already in the form, and checked. */
  typed?: SongFormProps['typed'];
  /** Fixtures: force the connection state; otherwise the browser's. */
  online?: boolean;
  /** Fixtures: the clock. */
  now?: Date;
}

const SUB = 'One library for every campus';
/** A song opens beside the list from here, and as a page of its own under it. */
const BESIDE_MIN_WIDTH = 1180;
const PHONE_MAX_WIDTH = 599;
const TOAST_MS = 4000;
const BESIDE = `(min-width: ${BESIDE_MIN_WIDTH}px)`;
const PHONE = `(max-width: ${PHONE_MAX_WIDTH}px)`;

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
 * Under 1180 an open song, or a form, takes the list's place. It opens at its top, and closing it, by any way,
 * puts the list back where it was left.
 */
function useListPlace(place: string) {
  const left = useRef(0);
  const wasOpen = useRef(false);
  const remember = useCallback(() => {
    const query = new URLSearchParams(window.location.search);
    if (!query.has('song') && !query.has('new')) left.current = window.scrollY;
  }, []);
  useLayoutEffect(() => {
    const open = place !== '';
    const before = wasOpen.current;
    wasOpen.current = open;
    if (besideTheList()) return;
    if (open) window.scrollTo(0, 0);
    else if (before && left.current > 0) return restoreScroll(left.current);
  }, [place]);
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
 * Last sung and Sung arrive after it. People who can edit get New song, and Edit in an open song: the form
 * (./edit) takes the song's place.
 */
export function SongsScreen({ loaders, access = '', renderSong, initialSungOpen = false, typed, online: forcedOnline, now }: SongsScreenProps) {
  const online = useOnline(forcedOnline);
  const phone = usePhone();
  const { address: asked, change, closeSong, closeForm } = useSongsAddress();
  const [attempt, setAttempt] = useState(0);

  const version = `${access} ${attempt}`;

  const library = useAnswer(loaders.library, version);
  /** The last library read. It stays while the next one is on its way, or got no answer. */
  const lastLibrary = useRef<Extract<LibraryAnswer, { ok: true }> | undefined>(undefined);
  if (library) lastLibrary.current = library.ok ? library : undefined;
  const earlier = library ? undefined : lastLibrary.current;
  const [savedSongs, setSavedSongs] = useState<ReadonlyMap<number, { version: string; page: SongPage }>>(new Map());
  const songs = useMemo(() => {
    const read = library?.ok ? library.songs : earlier?.songs;
    if (!read) return undefined;
    // A library read after the save holds it already.
    const saved = [...savedSongs.values()].filter((one) => earlier || one.version === version).map((one) => one.page);
    const all = withSaved(read, saved);
    return earlier ? forEveryone(all) : all;
  }, [library, earlier, savedSongs, version]);
  const canEdit = (library?.ok ? library : earlier)?.canEdit ?? false;
  const address = useMemo(() => allowedAddress(asked, canEdit), [asked, canEdit]);
  const usageAnswer = useAnswer(songs ? loaders.usage : null, version);
  const usage = usageAnswer?.ok ? usageAnswer.usage : undefined;
  const usageFailed = usageAnswer !== undefined && !usage;
  // The lyrics are only for Find, so they are asked for when something is typed.
  const finding = Boolean(address.find.trim());
  const wordsAnswer = useAnswer(songs && finding ? loaders.words : null, version);
  const lastWords = useRef<Record<number, string> | undefined>(undefined);
  if (wordsAnswer) lastWords.current = wordsAnswer.ok ? wordsAnswer.words : undefined;
  const wordsRead = lastWords.current;
  const words = useMemo(
    () => wordsRead && { ...wordsRead, ...Object.fromEntries([...savedSongs].map(([id, { page }]) => [id, lyricWords(page.sections)])) },
    [wordsRead, savedSongs],
  );

  const index = useMemo(() => searchIndex(songs ?? [], words), [songs, words]);
  const facets = useMemo(() => facetsOf(songs ?? []), [songs]);
  const rows = useMemo(() => visibleSongs(songs ?? [], address, index, usage), [songs, address, index, usage]);
  const total = useMemo(() => (songs ?? []).filter((song) => !song.archived).length, [songs]);
  const loadedAt = useMemo(() => (songs ? clock(now ?? new Date()) : undefined), [songs, now]);
  const year = (now ?? new Date()).getFullYear();

  const remember = useListPlace(asked.form === 'new' ? 'new' : asked.song === null ? '' : `${asked.form} ${asked.song}`);
  const songHeadingId = useId();
  const backRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const focusPending = useRef(false);
  const returnToId = useRef<number | 'new' | null>(null);
  const editRef = useRef<HTMLButtonElement | null>(null);
  const newRef = useRef<HTMLButtonElement | null>(null);
  const pages = useRef(new Map<number, SongPage>());
  const [toast, setToast] = useState<{ text: string } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const { editing } = loaders;
  const open = songs?.find((song) => song.id === address.song);
  /** The form holds something typed. */
  const dirty = useRef(false);
  const shownForm = useRef<number | 'new' | null>(null);
  const askedForm = address.form === 'new' ? 'new' : address.form === 'edit' ? address.song : null;
  const mayEdit = Boolean(editing && canEdit && songs && (askedForm === 'new' || (open && !open.archived)));
  // What was typed outlives a change of the person's own access: a save then says what is wrong.
  const form = askedForm !== null && (mayEdit || (dirty.current && shownForm.current === askedForm)) ? askedForm : null;
  useLayoutEffect(() => {
    shownForm.current = form;
  }, [form]);

  const focusSongPane = useCallback(() => {
    const target = besideTheList() ? closeRef.current : backRef.current;
    (target ?? headingRef.current)?.focus();
  }, []);

  const openSong = useCallback(
    (songId: number) => {
      if (address.song === songId && !address.form) {
        returnToId.current = songId;
        focusPending.current = false;
        focusSongPane();
        return;
      }
      askToLeave(() => {
        remember();
        returnToId.current = songId;
        focusPending.current = true;
        if (address.song === songId) closeForm();
        else change({ song: songId, form: '' });
      });
    },
    [remember, address.song, address.form, focusSongPane, change, closeForm],
  );
  const openNew = useCallback(
    () =>
      askToLeave(() => {
        if (address.form === 'new') return;
        remember();
        returnToId.current = 'new';
        focusPending.current = true;
        change({ song: null, form: 'new' });
      }),
    [remember, address.form, change],
  );
  const openEdit = useCallback(() => {
    focusPending.current = true;
    change({ form: 'edit' });
  }, [change]);
  const versionNow = useRef(version);
  versionNow.current = version;
  const onSaved = (page: SongPage, leaving: boolean) => {
    setSavedSongs((was) => new Map(was).set(page.id, { version: versionNow.current, page }));
    setToast({ text: form === 'new' ? 'Song added for every campus' : 'Saved for every campus' });
    if (leaving) return;
    if (form === 'new') {
      returnToId.current = page.id;
      focusPending.current = true;
      change({ song: page.id, form: '' });
    } else closeForm();
  };
  const sortBy = useCallback((sort: SongSort) => change({ sort }), [change]);

  const place = !songs && form === null ? '' : form !== null ? `form ${form}` : address.song !== null ? `song ${address.song}` : '';
  const lastPlace = useRef('');

  // Keyboard focus follows the song when the user opens or closes it, never on a direct link load.
  useEffect(() => {
    const was = lastPlace.current;
    lastPlace.current = place;
    if (was === place) return;
    const wanted = focusPending.current;
    focusPending.current = false;
    if (place.startsWith('song')) {
      // Out of its form, the song gives the focus back to Edit.
      if (was === `form ${address.song}` && editRef.current) editRef.current.focus();
      else if (wanted || was === `form ${address.song}`) focusSongPane();
    } else if (!place && was) {
      const id = returnToId.current;
      returnToId.current = null;
      if (id === 'new') newRef.current?.focus();
      else if (id !== null) {
        const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-song-id]'));
        buttons.find((button) => button.dataset.songId === String(id))?.focus();
      }
    }
  }, [place, address.song, focusSongPane]);

  // Crossing 1180px swaps which bar control (Back vs Close) is visible; keep focus on the visible one.
  useEffect(() => {
    if (!place) return;
    const list = media(BESIDE);
    if (!list) return;
    const onResize = (event: MediaQueryListEvent) => {
      if (event.matches && document.activeElement === backRef.current) closeRef.current?.focus();
      else if (!event.matches && document.activeElement === closeRef.current) backRef.current?.focus();
    };
    list.addEventListener('change', onResize);
    return () => list.removeEventListener('change', onResize);
  }, [place]);

  // Escape closes the open song, or its form, when no dialog or menu above it handles Escape first.
  useEffect(() => {
    if (!place) return;
    const inForm = place.startsWith('form');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      event.preventDefault();
      if (inForm) askToLeave(closeForm);
      else closeSong();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [place, closeSong, closeForm]);

  const sub = songs ? `${total} ${total === 1 ? 'song' : 'songs'} · one library for every campus` : SUB;

  let body: ReactNode;
  if (library === undefined && !songs) body = <Waiting />;
  else if (library !== undefined && !library?.ok) {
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
    if (earlier && (address.archived || address.missing)) {
      // Only for people who can edit: it waits for the new answer.
      list = LOADING;
    } else if (rows.length > 0) {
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
              <p className="v3-small v3-muted">
                {canEdit && editing ? 'New song adds the first one, for every campus.' : 'Songs your team adds appear here.'}
              </p>
            </>
          )}
        </div>
      );
    }
    body = (
      <>
        <SongsTools
          address={address}
          onChange={change}
          facets={facets}
          canEdit={canEdit}
          onNew={canEdit && editing ? openNew : undefined}
          newRef={newRef}
          online={online}
        />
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

  const openSongProps: OpenSong | null =
    address.song !== null && songs
      ? {
          songId: address.song,
          song: open,
          canEdit,
          online,
          usage: usage ? 'ready' : usageFailed ? 'failed' : 'loading',
          summary: usage?.[address.song],
          version,
          saved: savedSongs.get(address.song)?.version === version ? savedSongs.get(address.song)?.page : undefined,
          pages: pages.current,
          onClose: closeSong,
          onEdit: editing && canEdit ? openEdit : undefined,
        }
      : null;

  const refs = { backRef, closeRef, headingRef, headingId: songHeadingId };
  let pane: ReactNode = null;
  if (form !== null && editing) {
    pane = (
      <SongForm
        key={form}
        song={form}
        title={open?.title}
        editing={editing}
        songs={songs ?? []}
        online={online}
        takeFocus={focusPending.current}
        dirty={dirty}
        onLeave={closeForm}
        onOpenSong={openSong}
        onSaved={onSaved}
        typed={typed}
        {...refs}
      />
    );
  } else if (openSongProps) {
    if (renderSong) pane = renderSong(openSongProps);
    else if (loaders.song && loaders.history) {
      pane = (
        <SongReader
          open={openSongProps}
          loadSong={loaders.song}
          loadHistory={loaders.history}
          year={year}
          initialSungOpen={initialSungOpen}
          editRef={editRef}
          {...refs}
        />
      );
    } else pane = <SongPaneBar title={open?.title ?? 'Song'} onClose={closeSong} {...refs} />;
  }
  const ownLabel = Boolean(renderSong) && form === null;

  return (
    <>
      <Frame online={online} loadedAt={loadedAt} sub={sub}>
        {body}
      </Frame>
      {/* Under 1180 the song takes the screen: until the library is read, its loading and error states keep it. */}
      {pane ? (
        <aside className="sg-pane" aria-labelledby={ownLabel ? undefined : songHeadingId} aria-label={ownLabel ? (open?.title ?? 'Song') : undefined}>
          {pane}
        </aside>
      ) : null}
      {toast ? <Toast key={toast.text}>{toast.text}</Toast> : null}
    </>
  );
}
