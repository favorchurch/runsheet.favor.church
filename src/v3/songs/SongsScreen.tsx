'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NO_ARTIST } from '@/lib/v3/songs/artists';
import { toLibrarySong } from '@/lib/v3/songs/library';
import type {
  ArtistsPageAnswer,
  ArtistsQuery,
  LibrarySong,
  SongAnswer,
  SongHistoryAnswer,
  SongPage,
  SongsPageAnswer,
  SongsQuery,
  SongUsageAnswer,
  SongUsageSummary,
} from '@/lib/v3/songs/types';
import { askToLeave } from '@/v3/draft/leave';
import { useOnline } from '@/v3/services/useOnline';
import { Button, Dialog, Note, Toast, VisuallyHidden } from '@/v3/ui';
import { NoOverlayEntry } from '@/v3/ui/overlayHistory';
import { ArtistsView } from './ArtistsView';
import { Frame, ListSwitch, LOADING, NotRead, PHONE, SUB, useListTop, useMedia, WINDOW, clock } from './frame';
import { SongForm, type SongEditing, type SongFormProps } from './edit/SongForm';
import { Letters } from './Letters';
import { SongList } from './SongList';
import { SongPages } from './SongPages';
import { SongPaneBar } from './SongPaneBar';
import { SongReader } from './SongReader';
import { SongsTools } from './SongsTools';
import { useAnswer } from './useAnswer';
import { keepListPlace, LIST_SHOWN, useListPlace } from './useListPlace';
import { useSongsAddress, type SongsAddressApi } from './useSongsAddress';
import { useSongsPage } from './useSongsPage';
import { useSwipePages } from './useSwipePages';
import {
  allowedAddress,
  ARTISTS,
  CLEARED,
  EMPTY_ADDRESS,
  emptyMessage,
  facetsOf,
  forEveryone,
  isFiltering,
  type SongsAddress,
  type SongSort,
  type SongUsage,
} from './view';

/** A song saved on this screen. */
interface Saved {
  access: string;
  /** Which save it was. */
  round: number;
  page: SongPage;
  /** The first list read after it. */
  readBy?: SongsPageAnswer;
}

/** What the screen reads: the actions of the app, or a fixture's made-up songs. */
export interface SongsLoaders {
  /** One page of the library, searched, filtered and sorted over all of it. */
  page: (query: SongsQuery) => Promise<SongsPageAnswer>;
  /** One page of the artists. Without it there is no list of them. */
  artists?: (query: ArtistsQuery) => Promise<ArtistsPageAnswer>;
  /** How often and when these songs were sung. */
  usage: (songIds: number[]) => Promise<SongUsageAnswer>;
  song?: (songId: number) => Promise<SongAnswer>;
  history?: (songId: number) => Promise<SongHistoryAnswer>;
  /** Without it nobody can change a song here. */
  editing?: SongEditing;
}

/** What the slot for the open song is given. */
export interface OpenSong {
  songId: number;
  /** The song's row. Absent when it is not on the page shown, or the library this person gets does not hold it. */
  song: LibrarySong | undefined;
  canEdit: boolean;
  online: boolean;
  /** The list's numbers, so the open song does not read them again. Of a song not on the page, read for it. */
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
  /** The id of the heading that names the window or the page the song is in. */
  headingId: string;
}

export interface SongsScreenProps {
  loaders: SongsLoaders;
  /**
   * Whose read and with which access. When it changes everything is read again. What only the earlier access
   * gave goes at once; the rest stays in place until the answer is in, with a form and a playing video.
   */
  access?: string;
  /** The open song: its page under 900, the window over the list from 900. */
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

const TOAST_MS = 4000;


/** The Songs route's own loading state. */
export function SongsPending() {
  return (
    <Frame online sub={SUB} tools={<SongsTools address={EMPTY_ADDRESS} onChange={() => undefined} facets={facetsOf([])} canEdit={false} waiting />}>
      {LOADING}
    </Frame>
  );
}

/**
 * Songs (issue 669): one library for every campus. The header row holds Find, Filters and, for people who can
 * edit, New song (./SongsTools). The server searches, filters and sorts the whole library and gives one page of
 * it (./useSongsPage); Last sung and Sung of its rows arrive after it. An open song is a window over the list
 * from 900, and a page under it. Edit in it, and New song, open the form (./edit) in the same place.
 */
export function SongsScreen(props: SongsScreenProps) {
  const at = useSongsAddress();
  const { view, artist, find, sort, page } = at.address;
  const isArtists = view === 'artists' && props.loaders.artists !== undefined;
  /** The list of artists as it was left, for the way back to it. */
  const artistsLeft = useRef<Partial<SongsAddress>>({});
  const opened = useRef('');
  useLayoutEffect(() => {
    if (isArtists) artistsLeft.current = { find, sort, page };
  }, [isArtists, find, sort, page]);

  /** What was pressed is gone with its list: the focus goes to what stands for it in the next one. */
  const toFocus = useRef('');
  const list = `${isArtists} ${artist}`;
  const lastList = useRef(list);
  useLayoutEffect(() => {
    if (lastList.current === list) return;
    lastList.current = list;
    if (!window.history.state?.[LIST_SHOWN]) window.scrollTo(0, 0);
    if (toFocus.current) document.querySelector<HTMLElement>(toFocus.current)?.focus({ preventScroll: true });
    toFocus.current = '';
  }, [list]);

  const { change } = at;
  const show = useCallback(
    (next: SongsAddress['view']) => {
      // Pressed again, the list on screen keeps its search and filters.
      if (next === (isArtists ? 'artists' : 'songs') && !artist) return;
      toFocus.current = '.sg-switch [aria-pressed="true"]';
      change({ ...CLEARED, view: next, artist: '' });
    },
    [change, isArtists, artist],
  );
  const openArtist = useCallback(
    (name: string) => {
      keepListPlace();
      opened.current = name;
      toFocus.current = '.sg-artist-all';
      change({ ...CLEARED, view: 'songs', artist: name });
    },
    [change],
  );
  const allArtists = useCallback(() => {
    opened.current = artist;
    change({ ...CLEARED, view: 'artists', artist: '', page: 1, ...artistsLeft.current }, true);
  }, [change, artist]);

  return isArtists ? (
    <ArtistsView {...props} load={props.loaders.artists!} at={at} onShow={show} onOpen={openArtist} opened={opened} />
  ) : (
    <SongsView {...props} at={at} onShow={show} onAllArtists={allArtists} />
  );
}

interface SongsViewProps extends SongsScreenProps {
  at: SongsAddressApi;
  onShow: (view: SongsAddress['view']) => void;
  onAllArtists: () => void;
}

/** The list of songs, all of them or one artist's, and the open song. */
function SongsView({ loaders, access = '', renderSong, initialSungOpen = false, typed, online: forcedOnline, now, at, onShow, onAllArtists }: SongsViewProps) {
  const online = useOnline(forcedOnline);
  const phone = useMedia(PHONE, false);
  const inWindow = useMedia(WINDOW, true);
  const { address: asked, ready, change, closeSong, closeForm, putListUnder, settlePage } = at;

  /** The songs saved here, and how many saves there were: after each the list is asked again. */
  const [saves, setSaves] = useState<{ round: number; songs: ReadonlyMap<number, Saved> }>({ round: 0, songs: new Map() });
  const query = useMemo<SongsQuery | null>(
    () =>
      ready
        ? {
            artist: asked.artist,
            find: asked.find.trim(),
            key: asked.key,
            tempo: asked.tempo,
            theme: asked.theme,
            sort: asked.sort,
            missing: asked.missing,
            archived: asked.archived,
            page: asked.page,
          }
        : null,
    [ready, asked],
  );
  const { got, held, loading, failure, retry } = useSongsPage(loaders.page, query, access, saves.round, online);
  const shown = got?.answer;
  // The first list read after a save is the one that save asked for.
  useLayoutEffect(() => {
    if (!got) return;
    saves.songs.forEach((saved) => {
      if (got.round >= saved.round) saved.readBy ??= got.answer;
    });
  }, [got, saves]);
  /** Read with an earlier access, while it is read again with the one there is now. */
  const earlier = got !== undefined && got.access !== access;
  const rows = useMemo(() => {
    if (!got) return [];
    const all = got.answer.songs.map((row): LibrarySong => {
      const saved = saves.songs.get(row.id);
      // What is asked for after the save holds it already. Only the whole library knows which titles are doubled.
      return saved && saved.round > got.round ? { ...(row.double ? { double: row.double } : {}), ...toLibrarySong(saved.page) } : row;
    });
    return earlier ? forEveryone(all) : all;
  }, [got, saves, earlier]);
  const canEdit = shown?.canEdit ?? false;
  const address = useMemo(() => allowedAddress(asked, canEdit), [asked, canEdit]);
  const answeredPage = held ? shown?.page : undefined;
  useEffect(() => {
    if (answeredPage !== undefined && answeredPage !== asked.page) settlePage(answeredPage);
  }, [answeredPage, asked.page, settlePage]);

  // The numbers of the rows: with the page when it is sorted by them, and read after it otherwise.
  const ids = useMemo(() => got?.answer.songs.map((song) => song.id) ?? [], [got]);
  const needsNumbers = !earlier && ids.length > 0 && !shown?.usage && !shown?.usageFailed;
  const numbersAnswer = useAnswer(needsNumbers ? () => loaders.usage(ids) : null, got?.keys[0] ?? '');
  const numbers = shown?.usage ?? (numbersAnswer?.ok ? numbersAnswer.usage : undefined);
  /** The last numbers read. They stay while a page with the same songs is read again. */
  const counted = useRef<{ access: string; ids: ReadonlySet<number>; usage: SongUsage } | null>(null);
  if (got && numbers) counted.current = { access: got.access, ids: new Set(ids), usage: numbers };
  const last = counted.current;
  const usage = last && last.access === access && ids.every((id) => last.ids.has(id)) ? last.usage : undefined;
  const usageFailed = !earlier && !usage && Boolean(shown?.usageFailed || (numbersAnswer !== undefined && !numbersAnswer?.ok));
  /** The open song is not on the page shown: its numbers are read for it alone. */
  const apart = shown && address.song !== null && !ids.includes(address.song) ? address.song : null;
  const apartAnswer = useAnswer(apart === null ? null : () => loaders.usage([apart]), `${access} ${apart}`);

  const facets = useMemo(() => {
    const read = shown?.facets ?? facetsOf([]);
    // Only editors are given the Missing counts: those of an earlier access are not shown.
    return earlier ? { ...read, missing: undefined } : read;
  }, [shown, earlier]);
  const themes = useMemo(() => facets.themes.map(([name]) => name), [facets]);
  const loadedAt = useMemo(() => (got ? clock(now ?? new Date()) : undefined), [got, now]);
  const year = (now ?? new Date()).getFullYear();

  const remember = useListPlace(asked.form === 'new' ? 'new' : asked.song === null ? '' : `${asked.form} ${asked.song}`, inWindow, rows.length > 0);
  useListTop(address, shown !== undefined);
  const songHeadingId = useId();
  const outRef = useRef<HTMLButtonElement | null>(null);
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
  // A saved song stands for the open one until the list is read once more: Rock may hold another by then.
  const savedSong = address.song === null ? undefined : saves.songs.get(address.song);
  const savedOpen = savedSong && (!savedSong.readBy || savedSong.readBy === shown) ? savedSong : undefined;
  const open = rows.find((song) => song.id === address.song) ?? (savedOpen && !earlier ? toLibrarySong(savedOpen.page) : undefined);
  /** The form holds something typed. */
  const dirty = useRef(false);
  const shownForm = useRef<number | 'new' | null>(null);
  const askedForm = address.form === 'new' ? 'new' : address.form === 'edit' ? address.song : null;
  // A song that is not on the page may be archived: its form finds that out, and closes.
  const mayEdit = Boolean(editing && canEdit && !open?.archived);
  // What was typed outlives a change of the person's own access: a save then says what is wrong.
  const form = askedForm !== null && (mayEdit || (dirty.current && shownForm.current === askedForm)) ? askedForm : null;
  useLayoutEffect(() => {
    shownForm.current = form;
  }, [form]);

  const focusSongPane = useCallback(() => {
    (outRef.current ?? headingRef.current)?.focus();
  }, []);

  const openSong = useCallback(
    (songId: number) => {
      askToLeave(() => {
        remember();
        returnToId.current = songId;
        focusPending.current = true;
        if (address.song === songId) closeForm();
        else change({ song: songId, form: '' });
      });
    },
    [remember, address.song, change, closeForm],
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
  const accessNow = useRef(access);
  accessNow.current = access;
  const onSaved = (page: SongPage, leaving: boolean) => {
    setSaves(({ round, songs }) => ({
      round: round + 1,
      songs: new Map(songs).set(page.id, { access: accessNow.current, round: round + 1, page }),
    }));
    setToast({ text: form === 'new' ? 'Song added for every campus' : 'Saved for every campus' });
    if (leaving) return;
    if (form === 'new') {
      returnToId.current = page.id;
      focusPending.current = true;
      change({ song: page.id, form: '' });
    } else closeForm();
  };
  const sortBy = useCallback((sort: SongSort) => change({ sort }), [change]);
  const turnTo = (page: number) => (page === address.page ? retry() : change({ page }));
  /** After a page that was not read, the steps are from the one on screen: pressed again, it is asked again. */
  const pageFrom = failure && shown ? shown.page : address.page;
  const listRef = useRef<HTMLDivElement>(null);

  const place = form !== null ? `form ${form}` : shown && address.song !== null ? `song ${address.song}` : '';
  const lastPlace = useRef('');
  const pagesCount = rows.length > 0 && shown ? shown.pages : 0;
  useSwipePages(listRef, !inWindow && !place && pagesCount > 1, {
    previous: online && pageFrom > 1 ? () => turnTo(pageFrom - 1) : undefined,
    next: online && pageFrom < pagesCount ? () => turnTo(pageFrom + 1) : undefined,
  });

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
      // Opened by its link, it came from no row: the song's own row is the nearest.
      const id = String(returnToId.current ?? was.split(' ')[1]);
      returnToId.current = null;
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-song-id]'));
      const from = id === 'new' ? newRef.current : buttons.find((button) => button.dataset.songId === id);
      // A row that the filters now leave out is not there to take it.
      (from ?? newRef.current)?.focus({ preventScroll: true });
    }
  }, [place, address.song, focusSongPane]);

  // Crossing 900 swaps Back for Close: the focus that was on the one goes to the other.
  const wasInWindow = useRef(inWindow);
  useEffect(() => {
    if (wasInWindow.current === inWindow) return;
    wasInWindow.current = inWindow;
    if (place && document.activeElement === document.body) focusSongPane();
  }, [inWindow, place, focusSongPane]);

  // Back closes the window, also when its own link opened it.
  useEffect(() => {
    if (place && inWindow) putListUnder();
  }, [place, inWindow, putListUnder]);

  const leave = form === null ? closeSong : () => askToLeave(closeForm);
  const leaveNow = useRef(leave);
  leaveNow.current = leave;
  // On its page Escape leaves it too, when no dialog or menu above it handles Escape first. The window does so itself.
  useEffect(() => {
    if (!place || inWindow) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      event.preventDefault();
      leaveNow.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [place, inWindow]);

  const total = shown?.songCount;
  const sub = total === undefined ? SUB : `${total} ${total === 1 ? 'song' : 'songs'} · one library for every campus`;
  const offline = online ? null : <p className="sg-note v3-small v3-muted">Search and pages need a connection.</p>;
  const notRead = (what: string) => <NotRead what={what} refusal={failure?.refusal} onRetry={retry} />;

  let body: ReactNode;
  if (!shown) {
    body = failure ? (
      <>
        {offline}
        {notRead('Could not load the songs.')}
      </>
    ) : (
      LOADING
    );
  } else {
    let list: ReactNode = null;
    // By title alone, and not for the few songs of one artist.
    const letters = shown.letters && shown.letters.length > 1 && !address.artist ? shown.letters : undefined;
    if (earlier && (address.archived || address.missing)) {
      // Only for people who can edit: it waits for the new answer.
      list = LOADING;
    } else if (rows.length > 0) {
      list = (
        <>
          {letters ? (
            <Letters places={letters} list={listRef} page={shown.page} held={held} loading={loading} rows={shown} online={online} what="songs" onPage={turnTo} />
          ) : null}
          <div className="sg-list" ref={listRef} aria-busy={loading || undefined}>
            <SongList
              songs={rows}
              usage={usage}
              selected={address.song}
              sort={shown.sort}
              onSort={sortBy}
              onOpen={openSong}
              canEdit={canEdit}
              narrow={phone}
              letters={letters !== undefined}
              bands={letters !== undefined && !inWindow}
              year={year}
            />
          </div>
          <SongPages shown={{ ...shown, count: shown.songs.length }} page={pageFrom} online={online} onPage={turnTo} />
        </>
      );
    } else if (loading) {
      // Nothing is known yet of what is asked for now.
      list = LOADING;
    } else if (held) {
      list = (
        <div className="v3-svcs-empty">
          {isFiltering(address) || address.artist ? (
            <>
              <p className="v3-b">{emptyMessage(address)}</p>
              {isFiltering(address) ? (
                <Button variant="quiet" className="v3-fl-clear" onClick={() => change(CLEARED)}>
                  Clear filter
                </Button>
              ) : null}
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
        {offline}
        {failure && online ? notRead('Could not load these songs.') : null}
        {usageFailed ? (
          <div className="sg-note" role="status">
            <Note tone="warn">Could not load when songs were sung.</Note>
          </div>
        ) : null}
        <VisuallyHidden>
          <span role="status">{loading ? 'Loading songs' : ''}</span>
        </VisuallyHidden>
        {list}
      </>
    );
  }

  const apartUsage = apartAnswer?.ok ? apartAnswer.usage : undefined;
  const openUsage = apart === null ? usage : apartUsage;
  const openUsageFailed = apart === null ? usageFailed : apartAnswer !== undefined && !apartUsage;
  const openSongProps: OpenSong | null =
    address.song !== null && shown
      ? {
          songId: address.song,
          song: open,
          canEdit,
          online,
          usage: openUsage ? 'ready' : openUsageFailed ? 'failed' : 'loading',
          summary: openUsage?.[address.song],
          version: access,
          saved: savedOpen?.access === access ? savedOpen.page : undefined,
          pages: pages.current,
          onClose: closeSong,
          onEdit: editing && canEdit ? openEdit : undefined,
          headingId: songHeadingId,
        }
      : null;

  const refs = { inWindow, outRef, headingRef, headingId: songHeadingId };
  let pane: ReactNode = null;
  // Which person may have a form is known with the first page.
  if (form !== null && editing) {
    pane = (
      <SongForm
        key={form}
        song={form}
        title={open?.title}
        editing={editing}
        themes={themes}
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
  const tools = (
    <SongsTools
      address={address}
      onChange={change}
      facets={facets}
      canEdit={canEdit}
      waiting={!shown}
      onNew={canEdit && editing ? openNew : undefined}
      newRef={newRef}
      online={online}
    />
  );

  return (
    <>
      <Frame online={online} loadedAt={loadedAt} sub={sub} tools={tools}>
        {loaders.artists ? (
          <ListSwitch
            value={address.artist ? 'artists' : 'songs'}
            onChange={(next) => (next === 'artists' && address.artist ? onAllArtists() : onShow(next))}
            artist={address.artist ? { name: address.artist === NO_ARTIST ? ARTISTS.none : address.artist, onAll: onAllArtists } : undefined}
          />
        ) : null}
        {body}
      </Frame>
      {/* The song is a step of the address already, so its window takes none of its own. Until the library is read,
          its loading and error states keep the screen. */}
      <NoOverlayEntry.Provider value>
        <Dialog
          open={pane !== null}
          onClose={leave}
          size="song"
          page={!inWindow}
          className="sg-pane"
          headingId={songHeadingId}
          initialFocusRef={outRef}
        >
          {pane}
        </Dialog>
      </NoOverlayEntry.Provider>
      {toast ? <Toast key={toast.text}>{toast.text}</Toast> : null}
    </>
  );
}
