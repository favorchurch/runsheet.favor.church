'use client';

import { useSyncExternalStore } from 'react';
import { SIDE_PREF_KEY, applySideCollapsed, isSideCollapsed } from './sidePreference';

const COLLAPSED = 'collapsed';

const listeners = new Set<() => void>();
/** Set when storage refuses a write: the choice holds for this page only. */
let unsaved: boolean | null = null;

function read(): boolean {
  if (unsaved !== null) return unsaved;
  try {
    return isSideCollapsed(window.localStorage.getItem(SIDE_PREF_KEY));
  } catch {
    return false;
  }
}

export function setSideCollapsed(collapsed: boolean): void {
  try {
    if (collapsed) window.localStorage.setItem(SIDE_PREF_KEY, COLLAPSED);
    else window.localStorage.removeItem(SIDE_PREF_KEY);
    unsaved = null;
  } catch {
    unsaved = collapsed;
  }
  applySideCollapsed(collapsed);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab of this device changed it.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== SIDE_PREF_KEY) return;
    applySideCollapsed(read());
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** The device's choice: true when the right column is collapsed. Open on the server and first paint. */
export function useSideCollapsed(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}

/** Applies what this device has saved to <html>: a client navigation into V3 skips the boot script. */
export function applyStoredSideCollapsed(): void {
  applySideCollapsed(read());
}
