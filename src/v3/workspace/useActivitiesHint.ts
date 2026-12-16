'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createHintStore, scheduleHint, type HintEnvironment } from '@/v3/motion';
import type { SwipeSide } from './ActivityItem';
import { ROW_SELECTOR, rowId } from './reorderDrag';

/**
 * The first-use hint for activities (SPEC 14.8): once per person, 0.7 s after arriving, on touch-sized
 * layouts only, never during a running service, never to a role without the gesture. A tip line shows
 * above the list. With it the first fully visible row slides to show Edit, returns, shows Duplicate and
 * Delete, and returns. Any touch stops it, and it cannot run an action. If no row is on screen it waits for
 * the first scroll that brings one in. Reduced motion shows the tip line only.
 */

const PEEK_OPEN_MS = 700;
const PEEK_GAP_MS = 350;

export interface ActivitiesHintOptions {
  personId?: number;
  /** The browser has said how wide it is: until then no layout can be judged. */
  ready: boolean;
  /** Read when scheduling and again when the delay ends. */
  facts: () => Omit<HintEnvironment, 'context'>;
  listRef: RefObject<HTMLElement | null>;
  headerRef: RefObject<HTMLElement | null>;
  /** Swipe a row open (a side) or shut (null), through the workspace's one-row-at-a-time state. */
  openRow: (id: number, side: SwipeSide | null) => void;
  /** Whether a row has an Edit side (an editor is available). */
  hasEditSide: boolean;
  /** Show the tip line at once (fixtures). */
  initialTip?: boolean;
}

export function useActivitiesHint({ personId, ready, facts, listRef, headerRef, openRow, hasEditSide, initialTip = false }: ActivitiesHintOptions) {
  const store = useMemo(() => createHintStore({ personId: personId === undefined ? undefined : String(personId) }), [personId]);
  const [tip, setTip] = useState(initialTip);
  const stopPeek = useRef<(() => void) | null>(null);
  const latest = useRef({ facts, openRow, hasEditSide });
  latest.current = { facts, openRow, hasEditSide };

  const firstVisibleRow = useCallback((): number | null => {
    const list = listRef.current;
    if (!list) return null;
    const top = headerRef.current?.getBoundingClientRect().bottom ?? 0;
    for (const el of list.querySelectorAll<HTMLElement>(ROW_SELECTOR)) {
      const rect = el.getBoundingClientRect();
      if (rect.top >= top && rect.bottom <= window.innerHeight) return rowId(el);
    }
    return null;
  }, [listRef, headerRef]);

  const peek = useCallback(() => {
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    let shown: number | null = null;
    const stop = () => {
      timers.forEach(clearTimeout);
      timers.length = 0;
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('pointerdown', stop, true);
      document.removeEventListener('keydown', stop, true);
      if (shown !== null) latest.current.openRow(shown, null);
      shown = null;
      stopPeek.current = null;
    };
    const play = (id: number) => {
      const { openRow: open, hasEditSide: edit } = latest.current;
      shown = id;
      let at = 0;
      if (edit) {
        timers.push(setTimeout(() => open(id, 'start'), at));
        at += PEEK_OPEN_MS;
        timers.push(setTimeout(() => open(id, null), at));
        at += PEEK_GAP_MS;
      }
      timers.push(setTimeout(() => open(id, 'end'), at));
      at += PEEK_OPEN_MS;
      timers.push(setTimeout(() => open(id, null), at));
      timers.push(setTimeout(stop, at + PEEK_GAP_MS));
    };
    function onScroll() {
      const id = firstVisibleRow();
      if (id === null) return;
      window.removeEventListener('scroll', onScroll);
      play(id);
    }
    document.addEventListener('pointerdown', stop, true);
    document.addEventListener('keydown', stop, true);
    stopPeek.current = stop;
    const id = firstVisibleRow();
    if (id !== null) play(id);
    else window.addEventListener('scroll', onScroll, { passive: true });
  }, [firstVisibleRow]);

  useEffect(() => {
    if (!ready) return;
    const cancel = scheduleHint({
      store,
      getEnvironment: () => ({ context: 'activities', ...latest.current.facts() }),
      show: (plan) => {
        setTip(true);
        if (plan.peek) peek();
      },
    });
    return cancel;
  }, [ready, store, peek]);
  useEffect(() => () => stopPeek.current?.(), []);

  return { tip, dismiss: useCallback(() => setTip(false), []) };
}
