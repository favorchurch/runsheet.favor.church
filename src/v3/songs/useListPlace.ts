'use client';

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { restoreScroll } from '@/v3/shell/scrollMemory';
import { readSongsAddress, writeSongsAddress } from './view';

/** In sessionStorage: how far down each list was left, by its address. */
const STORE = 'v3-songs-places';
/** Marks a history entry that has shown the list, so a reload or a return to it goes back to its place. */
export const LIST_SHOWN = 'songsShown';

/** The list's own part of the address on screen: no open song and no form. */
const listHref = () => writeSongsAddress(window.location.href, { ...readSongsAddress(window.location.search), song: null, form: '' });

function places(): Record<string, number> {
  try {
    return JSON.parse(window.sessionStorage.getItem(STORE) ?? '{}');
  } catch {
    return {};
  }
}

function store(all: Record<string, number>): void {
  try {
    window.sessionStorage.setItem(STORE, JSON.stringify(all));
  } catch {
    // The list then opens at its top.
  }
}

/** Keeps the place of the list on screen, for the way back to it. */
export const keepListPlace = () => store({ ...places(), [listHref()]: window.scrollY });

/**
 * Where the list was left. Under 900 an open song, or a form, takes the list's place: it opens at its top, and
 * closing it, by any way, puts the list back. So does a page made wide enough to be a window over the list. A
 * reload, and a return from another page, put the list back too once its rows are there. So does the end of the
 * page's loading state, which takes the list away while the app router reads the page again.
 */
export function useListPlace(place: string, inWindow: boolean, listed: boolean) {
  const left = useRef(0);
  /** The song or form had the list's place. */
  const wasPage = useRef(false);
  /** The place to return to once the rows are in. */
  const back = useRef(0);
  /** How far down the page was when its loading state took it away. The browser then goes to the top. */
  const hiddenAt = useRef(0);
  const remember = useCallback(() => {
    const query = new URLSearchParams(window.location.search);
    if (!query.has('song') && !query.has('new')) left.current = window.scrollY;
  }, []);

  useEffect(() => {
    const path = window.location.pathname;
    if (window.history.state?.[LIST_SHOWN]) {
      const y = places()[listHref()] ?? 0;
      if (y > 0) left.current = back.current = y;
    }
    let seen: [href: string, y: number] | undefined;
    const onScroll = () => {
      const query = new URLSearchParams(window.location.search);
      if (window.location.pathname === path && !query.has('song') && !query.has('new')) seen = [listHref(), window.scrollY];
    };
    const keep = () => {
      if (!seen) return;
      store({ ...places(), [seen[0]]: seen[1] });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', keep);
    return () => {
      keep();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', keep);
    };
  }, []);

  useEffect(() => {
    if (!listed || window.history.state?.[LIST_SHOWN]) return;
    try {
      // With the app router's own marks: an entry without them makes it load the page again on the way back.
      window.history.replaceState({ ...window.history.state, [LIST_SHOWN]: true }, '');
    } catch {
      // A reload then opens at the top.
    }
  });

  // React ends the layout effects of what it hides, and starts them all again when it shows it.
  useLayoutEffect(
    () => () => {
      hiddenAt.current = window.scrollY;
    },
    [],
  );

  useLayoutEffect(() => {
    const isPage = place !== '' && !inWindow;
    const before = wasPage.current;
    wasPage.current = isPage;
    const hidden = hiddenAt.current;
    hiddenAt.current = 0;
    if (isPage) window.scrollTo(0, 0);
    else if (before) {
      if (left.current > 0) return restoreScroll(left.current);
    } else if (hidden > 0) window.scrollTo(0, hidden);
  }, [place, inWindow]);

  useLayoutEffect(() => {
    if (!listed || !back.current) return;
    // Once. With a song or form in the list's place, closing it goes there.
    const y = back.current;
    back.current = 0;
    if (!wasPage.current) return restoreScroll(y);
  }, [listed]);

  return remember;
}
