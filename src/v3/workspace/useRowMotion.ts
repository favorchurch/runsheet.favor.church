'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { NO_MOTION, useMotion, type MotionApi, type MotionHandle } from '@/v3/motion';

/**
 * The timeline's row choreography (SPEC 14.2, 14.3 C6 and C12, 14.9, 14.10). Rows keep their identity
 * across a change: a row that stays moves from its old place to its new one (spatial), a row that
 * appears scales in from 96% and fades in, and a row that leaves fades out at 96% where it was while
 * the rows below close the gap. Calm and reduced modes come from the motion provider.
 *
 * Own actions call mark() just before the change, while the old rows are still on screen: that is
 * the "first" measurement. Changes nobody marked (a remote reload, a typing overlay) never move a
 * row. Positions are read from the viewport, so a scroll the workspace made to keep the reader in
 * place is part of both measurements and a row is never animated against it.
 */

/** A start time changed by your action rolls up this far and fades in, staggered per row. */
const ROLL_PX = 9;
const STAGGER_MS = 28;
const STAGGER_ROWS = 10;
/** A row that appears waits for the rows below to open the space. */
const ENTER_DELAY_MS = 40;
const ENTER_SCALE = 0.96;
/** Rows further than this from the viewport are not animated. */
const NEAR_PX = 600;

export interface MarkOptions {
  /** C12 Duplicate: the copy (new id) slides out from under its source row. */
  copy?: { id: number; of: number };
  /** C6: this activity just expanded, so its body scales in. */
  opened?: number;
  /** A row the caller springs itself (a dropped row, carrying the finger's speed): the list leaves it alone. */
  skip?: number;
}

export interface RowMotion {
  /** Own action: call before the rows change. */
  mark(options?: MarkOptions): void;
  /** The next change comes from someone else: start times only fade. */
  remote(): void;
}

interface Snap {
  top: number;
  height: number;
  el: HTMLElement;
}

interface Mark extends MarkOptions {
  snap: Map<string, Snap>;
}

/** The data-flip key of an activity row. */
export const rowFlipKey = (id: number) => `a${id}`;
const keyOf = rowFlipKey;
const near = (top: number, height: number) => top + height > -NEAR_PX && top < window.innerHeight + NEAR_PX;

function measure(list: HTMLElement): Map<string, Snap> {
  const rows = new Map<string, Snap>();
  for (const el of list.querySelectorAll<HTMLElement>(':scope > [data-flip]')) {
    const rect = el.getBoundingClientRect();
    rows.set(el.dataset.flip as string, { top: rect.top, height: rect.height, el });
  }
  return rows;
}

function startTimes(list: HTMLElement): Map<string, { el: HTMLElement; text: string }> {
  const times = new Map<string, { el: HTMLElement; text: string }>();
  for (const el of list.querySelectorAll<HTMLElement>(':scope > [data-flip] .v3-act-start')) {
    const key = (el.closest('[data-flip]') as HTMLElement).dataset.flip as string;
    times.set(key, { el, text: el.textContent ?? '' });
  }
  return times;
}

function leave(motion: MotionApi, snap: Snap, list: HTMLElement, listTop: number, track: (handle: MotionHandle) => void) {
  const ghost = document.createElement('ul');
  ghost.className = 'v3-ws-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.setAttribute('inert', '');
  ghost.style.cssText = `position:absolute;left:0;right:0;margin:0;padding:0;list-style:none;overflow:hidden;pointer-events:none;top:${snap.top - listTop}px;height:${snap.height}px`;
  snap.el.removeAttribute('data-flip');
  snap.el.style.translate = '';
  ghost.appendChild(snap.el);
  list.appendChild(ghost);
  const remove = () => ghost.remove();
  track(motion.animate(ghost, [{ scale: 1 }, { scale: ENTER_SCALE }], 'spatialFast', { fill: 'both' }));
  const fade = motion.animate(ghost, [{ opacity: 1 }, { opacity: 0 }], 'effects', { fill: 'both' });
  if (fade === NO_MOTION) remove();
  else void fade.finished.then(remove);
}

/**
 * Run after every commit of the list's host. signature is any value that changes when the host's
 * layout changes on its own (the elapsed count of a running service): the rows animate for it too.
 */
export function useRowMotion(listRef: RefObject<HTMLElement | null>, signature: unknown, options: { freezeTimes?: RefObject<boolean> } = {}): RowMotion {
  const motion = useMotion();
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const freezeTimes = options.freezeTimes;
  const pending = useRef<Mark | null>(null);
  const clearPending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remoteNext = useRef(false);
  const running = useRef<MotionHandle[]>([]);
  const times = useRef<Map<string, string> | null>(null);

  const mark = useCallback(
    (options?: MarkOptions) => {
      const list = listRef.current;
      if (!list) return;
      pending.current = { ...options, snap: measure(list) };
      // A mark whose change never came must not animate some later, unrelated one.
      if (clearPending.current) clearTimeout(clearPending.current);
      clearPending.current = setTimeout(() => (pending.current = null), 1000);
    },
    [listRef],
  );
  useEffect(
    () => () => {
      if (clearPending.current) clearTimeout(clearPending.current);
    },
    [],
  );
  const remote = useCallback(() => {
    remoteNext.current = true;
  }, []);

  // The host's layout changed by itself (a service activity's planned time passed): same choreography.
  const lastSignature = useRef(signature);
  if (lastSignature.current !== signature) {
    lastSignature.current = signature;
    // A reload from someone else that moves the time line stays quiet (14.9): only your own changes spring.
    if (!pending.current && !remoteNext.current) mark();
  }

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const api = motionRef.current;
    const track = (handle: MotionHandle) => {
      running.current.push(handle);
      void handle.finished.then(() => (running.current = running.current.filter((h) => h !== handle)));
    };
    const marked = pending.current;
    pending.current = null;
    const remoteChange = remoteNext.current && !marked;
    remoteNext.current = false;

    if (marked) {
      // Natural positions: what an earlier animation is still doing is not where the row is.
      for (const handle of running.current) handle.cancel();
      running.current = [];
      const now = measure(list);
      const listTop = list.getBoundingClientRect().top;
      const source = marked.copy ? now.get(keyOf(marked.copy.of)) : undefined;
      const skipKey = marked.skip === undefined ? undefined : keyOf(marked.skip);
      if (source) source.el.style.zIndex = '1';
      for (const [key, snap] of now) {
        const before = marked.snap.get(key);
        if (!before) {
          if (!near(snap.top, snap.height)) continue;
          if (source && marked.copy && key === keyOf(marked.copy.id)) {
            track(api.animate(snap.el, [{ translate: `0 ${source.top - snap.top}px` }, { translate: '0 0' }], 'spatial'));
            track(api.animate(snap.el, [{ opacity: 0.4 }, { opacity: 1 }], 'effects'));
          } else {
            track(api.animate(snap.el, [{ scale: ENTER_SCALE }, { scale: 1 }], 'spatialFast', { delayMs: ENTER_DELAY_MS }));
            track(api.animate(snap.el, [{ opacity: 0 }, { opacity: 1 }], 'effects', { delayMs: ENTER_DELAY_MS }));
          }
          continue;
        }
        const dy = before.top - snap.top;
        if (key !== skipKey && Math.abs(dy) > 0.5 && (near(snap.top, snap.height) || near(before.top, before.height))) {
          track(api.animate(snap.el, [{ translate: `0 ${dy}px` }, { translate: '0 0' }], 'spatialFast'));
        }
      }
      for (const [key, snap] of marked.snap) {
        if (!now.has(key) && near(snap.top, snap.height)) leave(api, snap, list, listTop, track);
      }
      if (source) {
        // The source stays above its copy until the copy has come out.
        const clear = () => (source.el.style.zIndex = '');
        const copying = running.current[running.current.length - 1];
        if (copying) void copying.finished.then(clear);
        else clear();
      }
      if (marked.opened !== undefined) {
        const body = now.get(keyOf(marked.opened))?.el.querySelector<HTMLElement>('.v3-act-b');
        if (body) {
          track(api.animate(body, [{ scale: ENTER_SCALE }, { scale: 1 }], 'spatialFast'));
          track(api.animate(body, [{ opacity: 0 }, { opacity: 1 }], 'effects'));
        }
      }
    }

    // While a row is being dragged the start times are a preview: the roll waits for the drop.
    if (freezeTimes?.current) return;
    // A start time that changed: yours rolls up and fades in, row by row downward; someone else's only fades.
    const next = startTimes(list);
    const before = times.current;
    times.current = new Map(Array.from(next, ([key, value]) => [key, value.text]));
    if (before) {
      let n = 0;
      for (const [key, { el, text }] of next) {
        const old = before.get(key);
        if (old === undefined || old === text) continue;
        if (remoteChange) {
          track(api.animate(el, [{ opacity: 0.3 }, { opacity: 1 }], 'effectsSlow'));
        } else {
          const delayMs = Math.min(n++, STAGGER_ROWS) * STAGGER_MS;
          track(api.animate(el, [{ translate: `0 ${ROLL_PX}px` }, { translate: '0 0' }], 'spatialFast', { delayMs }));
          track(api.animate(el, [{ opacity: 0.15 }, { opacity: 1 }], 'effects', { delayMs }));
        }
      }
    }
  });

  return { mark, remote };
}
