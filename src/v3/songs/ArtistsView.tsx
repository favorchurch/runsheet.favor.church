'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { NO_ARTIST, type Artist } from '@/lib/v3/songs/artists';
import { letterOf } from '@/lib/v3/songs/letters';
import type { ArtistsPageAnswer, ArtistsQuery } from '@/lib/v3/songs/types';
import { toneOf } from '@/v3/services/filter/tone';
import { formatDayMonth } from '@/v3/services/model';
import { useOnline } from '@/v3/services/useOnline';
import { Button, cx, MiniLoading, VisuallyHidden } from '@/v3/ui';
import { clock, Frame, ListSwitch, NotRead, SUB, useListTop, useMedia, WINDOW } from './frame';
import { inBands, Letters } from './Letters';
import { SongPages } from './SongPages';
import type { SongsScreenProps } from './SongsScreen';
import { SongsTools } from './SongsTools';
import { useListPlace } from './useListPlace';
import type { SongsAddressApi } from './useSongsAddress';
import { useSongsPage } from './useSongsPage';
import { useSwipePages } from './useSwipePages';
import { ARTISTS, facetsOf, type SongsAddress } from './view';

const NO_FACETS = facetsOf([]);
const addressOf = ({ name }: Artist) => name ?? NO_ARTIST;
const letterOfArtist = ({ name }: Artist) => (name === null ? undefined : letterOf(name));
const countOf = ({ songs }: Artist) => `${songs} ${songs === 1 ? 'song' : 'songs'}`;

interface RowsProps {
  artists: Artist[];
  onOpen: (artist: string) => void;
}

/** Under 900: a raised band for each letter, and one line of songs under each name. Rico, 2 January 2027: "A mobile, B desktop". */
function ArtistBands({ artists, onOpen }: RowsProps) {
  return (
    <div className="sg-artists">
      {inBands(artists, letterOfArtist).map(({ key, letter, rows }) => (
        <section className="sg-band" key={key}>
          {letter ? <h2 className="sg-band-h">{letter}</h2> : null}
          <ul className="sg-band-rows">
            {rows.map((artist) => (
              <li key={addressOf(artist)} data-letter={letter}>
                <button type="button" className="sg-who" data-artist={addressOf(artist)} onClick={() => onOpen(addressOf(artist))}>
                  <span className="sg-who-n">{artist.name ?? ARTISTS.none}</span>
                  <span className="sg-who-c">{countOf(artist)}</span>
                  <span className="sg-who-s">
                    {artist.recent.map((title) => (
                      <span key={title}>{title}</span>
                    ))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** From 900: a raised card for each, with the colour of the theme of the song sung last. */
function ArtistCards({ artists, onOpen, year, counted }: RowsProps & { year: number; /** When songs were sung is known. */ counted: boolean }) {
  return (
    <ul className="sg-artists sg-cards">
      {artists.map((artist) => {
        const { last, recent } = artist;
        return (
          <li key={addressOf(artist)} data-letter={letterOfArtist(artist)}>
            <button
              type="button"
              className={cx('sg-card', artist.theme && `v3-tone-${toneOf(artist.theme)}`)}
              data-artist={addressOf(artist)}
              onClick={() => onOpen(addressOf(artist))}
            >
              <span className="sg-card-in">
                <span className="sg-card-h">
                  <span className="sg-who-n">{artist.name ?? ARTISTS.none}</span>
                  <span className="sg-who-c">{countOf(artist)}</span>
                </span>
                {recent.slice(0, 2).map((title) => (
                  <span className="sg-card-s" key={title}>
                    {title}
                  </span>
                ))}
                {recent.length === 1 && counted ? (
                  <span className="sg-card-s v3-muted">{last ? ['Sung ' + formatDayMonth(last.date, year), last.campus].filter(Boolean).join(' · ') : 'Not sung yet'}</span>
                ) : null}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

interface ArtistsViewProps extends Pick<SongsScreenProps, 'access' | 'online' | 'now'> {
  load: (query: ArtistsQuery) => Promise<ArtistsPageAnswer>;
  at: SongsAddressApi;
  onShow: (view: SongsAddress['view']) => void;
  onOpen: (artist: string) => void;
  /** The artist opened last: on the way back its row takes the focus. */
  opened: RefObject<string>;
}

/** The artists of the songs in use, A to Z, each with how many songs (issue 793). One opens the list of its songs. */
export function ArtistsView({ load, at, onShow, onOpen, opened, access = '', online: forcedOnline, now }: ArtistsViewProps) {
  const online = useOnline(forcedOnline);
  const inWindow = useMedia(WINDOW, true);
  const { address, ready, change, settlePage } = at;
  const find = address.find.trim();
  const query = useMemo<ArtistsQuery | null>(() => (ready ? { find, page: address.page } : null), [ready, find, address.page]);
  const { got, held, loading, failure, retry } = useSongsPage(load, query, access, 0, online);
  const shown = got?.answer;
  // What was sung, and so which songs stand under a name, depends on the person's access: nothing of it from an earlier one.
  const earlier = got !== undefined && got.access !== access;
  const artists = useMemo(() => (earlier ? shown?.artists.map(({ name, songs }) => ({ name, songs, recent: [] })) : shown?.artists) ?? [], [earlier, shown]);
  const answeredPage = held ? shown?.page : undefined;
  useEffect(() => {
    if (answeredPage !== undefined && answeredPage !== address.page) settlePage(answeredPage);
  }, [answeredPage, address.page, settlePage]);

  const listed = (shown?.artists.length ?? 0) > 0;
  useListPlace('', inWindow, listed);
  useListTop(address, shown !== undefined);
  const loadedAt = useMemo(() => (got ? clock(now ?? new Date()) : undefined), [got, now]);

  const pageFrom = failure && shown ? shown.page : address.page;
  const pages = listed && shown ? shown.pages : 0;
  const turnTo = (page: number) => (page === address.page ? retry() : change({ page }));
  const list = useRef<HTMLDivElement>(null);
  useSwipePages(list, !inWindow && pages > 1, {
    previous: online && pageFrom > 1 ? () => turnTo(pageFrom - 1) : undefined,
    next: online && pageFrom < pages ? () => turnTo(pageFrom + 1) : undefined,
  });

  useLayoutEffect(() => {
    if (!listed || !opened.current) return;
    const name = opened.current;
    opened.current = '';
    // Safari gives a pressed button no focus: it is on the page's main then, around the list.
    if (document.activeElement && !document.activeElement.contains(list.current)) return;
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-artist]') ?? []);
    const row = rows.find((candidate) => candidate.dataset.artist === name);
    (row ?? document.querySelector<HTMLElement>('.sg-switch [aria-pressed="true"]'))?.focus({ preventScroll: true });
  }, [listed, opened]);

  const count = shown?.artistCount;
  const sub = count === undefined ? SUB : `${count} ${count === 1 ? ARTISTS.one : ARTISTS.many} · one library for every campus`;
  return (
    <Frame
      online={online}
      loadedAt={loadedAt}
      sub={sub}
      tools={<SongsTools address={address} onChange={change} facets={NO_FACETS} canEdit={false} waiting={!shown} findLabel={ARTISTS.find} findOnly />}
    >
      <ListSwitch value="artists" onChange={onShow} />
      {shown && !online ? <p className="sg-note v3-small v3-muted">Search and pages need a connection.</p> : null}
      {failure && (online || !shown) ? <NotRead what={`Could not load the ${ARTISTS.many}.`} refusal={failure.refusal} onRetry={retry} /> : null}
      <VisuallyHidden>
        <span role="status">{shown && loading ? `Loading ${ARTISTS.many}` : ''}</span>
      </VisuallyHidden>
      {shown && listed ? (
        <>
          {shown.letters.length > 1 ? (
            <Letters places={shown.letters} list={list} page={shown.page} held={held} loading={loading} rows={shown} online={online} what={ARTISTS.many} onPage={turnTo} />
          ) : null}
          <div className="sg-list" ref={list} aria-busy={loading || undefined}>
            {inWindow ? (
              <ArtistCards artists={artists} onOpen={onOpen} year={(now ?? new Date()).getFullYear()} counted={!shown.usageFailed} />
            ) : (
              <ArtistBands artists={artists} onOpen={onOpen} />
            )}
          </div>
          <SongPages shown={{ ...shown, count: shown.artists.length }} page={pageFrom} online={online} onPage={turnTo} />
        </>
      ) : held ? (
        <div className="v3-svcs-empty">
          <p className="v3-b">{find ? `No ${ARTISTS.many} match “${find}”.` : `No ${ARTISTS.many} yet.`}</p>
          {find ? (
            <Button variant="quiet" className="v3-fl-clear" onClick={() => change({ find: '' })}>
              Clear search
            </Button>
          ) : null}
        </div>
      ) : failure ? null : (
        <MiniLoading label={`Loading ${ARTISTS.many}`} rows={8} />
      )}
    </Frame>
  );
}
