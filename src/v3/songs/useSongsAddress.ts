'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { STEP_KEY } from '@/v3/draft/leave/guard';
import { ownState } from '@/v3/services/filter/FilterLine';
import { isOverlayStep, withoutOverlay } from '@/v3/ui/overlayHistory';
import { LIST_SHOWN } from './useListPlace';
import { EMPTY_ADDRESS, readSongsAddress, sameAddress, sameList, writeSongsAddress, type SongsAddress } from './view';

/** Safari refuses more than 100 history writes in 10 seconds, so fast typing is written in steps. */
const TYPING_WRITE_MS = 400;
/** Marks the history step that opened a song, so closing it is the same as Back. */
const OPENED = 'songsOpened';
/** Marks the history step that opened the edit form of the song under it. */
const EDITING = 'songsEditing';

/** A step back lands well within this. Until then another one is the same press again. */
const STEP_BACK_MS = 500;

/** Something is in the open song's place. */
const isOpen = (address: SongsAddress) => address.song !== null || address.form === 'new';
const samePlace = (a: SongsAddress, b: SongsAddress) => a.song === b.song && a.form === b.form;

/**
 * The marks as they were written, by the number of their step. The app router drops them from the entry on screen
 * when it reads the page again, and a song without its mark looks opened by its link.
 */
const written = new Map<unknown, { href: string; marks: Record<string, unknown> }>();

/** The current entry's state, with its marks. */
function entryState(): Record<string, unknown> {
  const state = ownState();
  const kept = written.get(state[STEP_KEY]);
  return kept?.href === window.location.href ? { ...kept.marks, ...state } : state;
}

function write(method: 'pushState' | 'replaceState', address: SongsAddress, state: Record<string, unknown>): void {
  try {
    window.history[method](state, '', writeSongsAddress(window.location.href, address));
    const marks = { ...(state[OPENED] ? { [OPENED]: true } : {}), ...(state[EDITING] ? { [EDITING]: true } : {}) };
    written.set(window.history.state?.[STEP_KEY], { href: window.location.href, marks });
  } catch {
    // The list follows without the address.
  }
}

export interface SongsAddressApi {
  address: SongsAddress;
  /** The address has been read: until then `address` is the empty one. */
  ready: boolean;
  /**
   * Typing in Find rewrites the current history step. Anything else adds one, for Back. Another search, filter or
   * sort starts at the first page, unless the change names one. `returning`: to a list that was left, at its place.
   */
  change: (patch: Partial<SongsAddress>, returning?: boolean) => void;
  /** Closes the open song, or the form of a new one. */
  closeSong: () => void;
  /** Out of the form, to the song or the list it was opened from. */
  closeForm: () => void;
  /** Puts the list one step under a song or form that its link opened, so that Back closes its window. */
  putListUnder: () => void;
  /** Writes the page the server answered with, when the one asked for is past the end. No step of its own. */
  settlePage: (page: number) => void;
}

/** The view is in the address (issue 669): filters, sort, the open song and its form. */
export function useSongsAddress(): SongsAddressApi {
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [ready, setReady] = useState(false);
  /** Typed text that is not in the address yet. */
  const pending = useRef<{ from: string; next: SongsAddress; timer: number } | null>(null);
  const lastWrite = useRef(0);
  /** What takes the song's place once the step back out of its form has landed. */
  const afterBack = useRef<Partial<SongsAddress> | null>(null);
  /** When the step back on its way was asked for. */
  const steppedBack = useRef(-Infinity);
  const shown = useRef(address);
  shown.current = address;

  const current = useCallback(
    () => (pending.current?.from === window.location.href ? pending.current.next : readSongsAddress(window.location.search)),
    [],
  );

  const drop = useCallback(() => {
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
  }, []);

  const flush = useCallback(() => {
    const waiting = pending.current;
    drop();
    if (waiting && waiting.from === window.location.href) write('replaceState', waiting.next, entryState());
  }, [drop]);

  /** Takes what the address says, when that is not what is shown already. */
  const sync = useCallback(() => {
    const next = current();
    setAddress((was) => (sameAddress(was, next) ? was : next));
  }, [current]);

  useEffect(() => {
    sync();
    setReady(true);
    const onPop = () => {
      steppedBack.current = -Infinity;
      if (isOverlayStep()) return;
      const patch = afterBack.current;
      afterBack.current = null;
      const was = shown.current;
      let next = current();
      // Out of a form, the list keeps the filters it got while the form was open.
      if (was.form && !next.form) next = { ...was, song: next.song, form: '' };
      next = { ...next, ...patch };
      if (!sameAddress(next, current())) write('replaceState', next, entryState());
      sync();
    };
    window.addEventListener('popstate', onPop);
    // A press may leave the page, so the address is complete before anything handles it.
    window.addEventListener('click', flush, true);
    window.addEventListener('pagehide', flush);
    return () => {
      flush();
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('click', flush, true);
      window.removeEventListener('pagehide', flush);
    };
  }, [sync, flush, current]);

  // Once Songs is left, another page may take a step of the same number.
  useEffect(() => () => written.clear(), []);

  // A link to /songs pressed on a filtered /songs keeps the screen mounted and fires no popstate.
  const query = useSearchParams()?.toString();
  useEffect(() => {
    if (!isOverlayStep()) sync();
  }, [query, sync]);

  const stepBack = useCallback(() => {
    // A second press before the first has landed would leave Songs.
    if (performance.now() - steppedBack.current < STEP_BACK_MS) return;
    steppedBack.current = performance.now();
    window.history.back();
  }, []);

  const change = useCallback(
    (patch: Partial<SongsAddress>, returning = false) => {
      const was = current();
      const next = { ...was, ...patch };
      if (!sameList(was, { ...next, page: was.page })) next.page = patch.page ?? 1;
      if (sameAddress(was, next)) return;
      if (next.find !== was.find && sameAddress(was, { ...next, find: was.find, page: was.page })) {
        drop();
        const wait = lastWrite.current + TYPING_WRITE_MS - Date.now();
        const now = () => {
          lastWrite.current = Date.now();
          write('replaceState', next, entryState());
        };
        if (!next.find || wait <= 0) now();
        else pending.current = { from: window.location.href, next, timer: window.setTimeout(flush, wait) };
      } else {
        flush();
        const state = withoutOverlay(entryState());
        if (was.form && samePlace(was, next)) {
          // A filter beside an open form is no step of its own, so that Back leaves the form for good.
          write('replaceState', next, state);
          setAddress(next);
          return;
        }
        if (isOpen(was) && isOpen(next) && !samePlace(was, next) && next.form !== 'edit') {
          // Another song takes the open one's place, so Back closes it. From a form opened over a song, that
          // place is one step back.
          if (state[EDITING]) {
            afterBack.current = { song: next.song, form: next.form };
            stepBack();
            return;
          }
          write('replaceState', next, state);
        } else {
          delete state[OPENED];
          delete state[EDITING];
          if (!returning && (was.view !== next.view || was.artist !== next.artist)) delete state[LIST_SHOWN];
          if (!isOpen(was) && isOpen(next)) state[OPENED] = true;
          if (was.form !== 'edit' && next.form === 'edit') state[EDITING] = true;
          write('pushState', next, state);
        }
      }
      setAddress(next);
    },
    [current, drop, flush, stepBack],
  );

  const closeSong = useCallback(() => {
    flush();
    if (entryState()[OPENED]) {
      stepBack();
      return;
    }
    const next: SongsAddress = { ...current(), song: null, form: '' };
    write('replaceState', next, entryState());
    setAddress(next);
  }, [current, flush, stepBack]);

  const closeForm = useCallback(() => {
    const was = current();
    if (was.form === 'new') {
      closeSong();
      return;
    }
    flush();
    if (entryState()[EDITING]) {
      stepBack();
      return;
    }
    const next: SongsAddress = { ...was, form: '' };
    write('replaceState', next, entryState());
    setAddress(next);
  }, [current, flush, closeSong, stepBack]);

  const putListUnder = useCallback(() => {
    flush();
    const now = current();
    // With the app router's own marks: an entry without them makes it load the page again on the way back.
    const state: Record<string, unknown> = { ...window.history.state, ...entryState() };
    if (!isOpen(now) || state[OPENED] || state[EDITING]) return;
    write('replaceState', { ...now, song: null, form: '' }, state);
    write('pushState', now, { ...state, [OPENED]: true });
  }, [current, flush]);

  const settlePage = useCallback(
    (page: number) => {
      const next = { ...current(), page };
      if (pending.current?.from === window.location.href) pending.current.next = next;
      else write('replaceState', next, entryState());
      setAddress(next);
    },
    [current],
  );

  return { address, ready, change, closeSong, closeForm, putListUnder, settlePage };
}
