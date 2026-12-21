'use client';

import { useSyncExternalStore } from 'react';

/** What the visit remembers about the table's size and Activity's pin (Z6). */
export interface ZoomView {
  /** 1 is 100%. */
  scale: number;
  /** Activity stays in place while the other columns scroll (C20). */
  pinned: boolean;
  /** The pin is off and Activity has scrolled out of view: its pill shows (C21). */
  away: boolean;
}

/**
 * The zoom and the pin choice for one visit to a runsheet. The workspace makes one and the grid, the bar's
 * pills and the pin toggle read it. A store and not React state: a pinch changes it many times a second, and
 * only the things that show it should draw again. It is gone when the runsheet is left (Z6).
 */
export interface ZoomStore {
  get(): ZoomView;
  subscribe(listener: () => void): () => void;
  /** The grid reports the scale it applied; the pill's reset asks for one. The grid clamps what it is asked. */
  setScale(scale: number): void;
  setPinned(pinned: boolean): void;
  setAway(away: boolean): void;
}

export function createZoomStore(): ZoomStore {
  let view: ZoomView = { scale: 1, pinned: true, away: false };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ZoomView>) => {
    const next = { ...view, ...patch };
    if (next.scale === view.scale && next.pinned === view.pinned && next.away === view.away) return;
    view = next;
    listeners.forEach((listener) => listener());
  };
  return {
    get: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setScale: (scale) => set({ scale }),
    // Pinning puts Activity back where it is seen: nothing is away any more.
    setPinned: (pinned) => set(pinned ? { pinned, away: false } : { pinned }),
    setAway: (away) => set({ away }),
  };
}

/** A part of the zoom view, drawn again only when that part changes. */
export function useZoom<T>(store: ZoomStore, pick: (view: ZoomView) => T): T {
  const read = () => pick(store.get());
  return useSyncExternalStore(store.subscribe, read, read);
}
