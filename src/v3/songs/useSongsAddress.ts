'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ownState } from '@/v3/services/filter/FilterLine';
import { isOverlayStep, withoutOverlay } from '@/v3/ui/overlayHistory';
import { EMPTY_ADDRESS, readSongsAddress, sameAddress, writeSongsAddress, type SongsAddress } from './view';

/** Safari refuses more than 100 history writes in 10 seconds, so fast typing is written in steps. */
const TYPING_WRITE_MS = 400;
/** Marks the history step that opened a song, so closing it is the same as Back. */
const OPENED = 'songsOpened';

function write(method: 'pushState' | 'replaceState', address: SongsAddress, state: Record<string, unknown>): void {
  try {
    window.history[method](state, '', writeSongsAddress(window.location.href, address));
  } catch {
    // The list follows without the address.
  }
}

export interface SongsAddressApi {
  address: SongsAddress;
  /** Typing in Find rewrites the current history step. Anything else adds one, for Back. */
  change: (patch: Partial<SongsAddress>) => void;
  closeSong: () => void;
}

/** The view is in the address (issue 669): filters, sort and the open song. */
export function useSongsAddress(): SongsAddressApi {
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  /** Typed text that is not in the address yet. */
  const pending = useRef<{ from: string; next: SongsAddress; timer: number } | null>(null);
  const lastWrite = useRef(0);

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
    if (waiting && waiting.from === window.location.href) write('replaceState', waiting.next, ownState());
  }, [drop]);

  /** Takes what the address says, when that is not what is shown already. */
  const sync = useCallback(() => {
    const next = current();
    setAddress((was) => (sameAddress(was, next) ? was : next));
  }, [current]);

  useEffect(() => {
    sync();
    const onPop = () => {
      if (!isOverlayStep()) sync();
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
  }, [sync, flush]);

  // A link to /songs pressed on a filtered /songs keeps the screen mounted and fires no popstate.
  const query = useSearchParams()?.toString();
  useEffect(() => {
    if (!isOverlayStep()) sync();
  }, [query, sync]);

  const change = useCallback(
    (patch: Partial<SongsAddress>) => {
      const was = current();
      const next = { ...was, ...patch };
      if (sameAddress(was, next)) return;
      if (sameAddress(was, { ...next, find: was.find })) {
        drop();
        const wait = lastWrite.current + TYPING_WRITE_MS - Date.now();
        const now = () => {
          lastWrite.current = Date.now();
          write('replaceState', next, ownState());
        };
        if (!next.find || wait <= 0) now();
        else pending.current = { from: window.location.href, next, timer: window.setTimeout(flush, wait) };
      } else {
        flush();
        const state = withoutOverlay(ownState());
        if (was.song !== null && next.song !== null && was.song !== next.song) {
          // Another song beside the list takes the open one's place, so Back closes the song.
          write('replaceState', next, state);
        } else {
          delete state[OPENED];
          if (was.song === null && next.song !== null) state[OPENED] = true;
          write('pushState', next, state);
        }
      }
      setAddress(next);
    },
    [current, drop, flush],
  );

  const closeSong = useCallback(() => {
    flush();
    if (window.history.state?.[OPENED]) {
      window.history.back();
      return;
    }
    const next = { ...current(), song: null };
    write('replaceState', next, ownState());
    setAddress(next);
  }, [current, flush]);

  return { address, change, closeSong };
}
