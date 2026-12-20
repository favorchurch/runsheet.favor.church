'use client';

import { useSyncExternalStore } from 'react';
import { DEFAULT_TYPE_PREFS, TYPE_PREFS_KEY, parseTypePrefs, serializeTypePrefs, type TypePrefs } from './prefs';

/**
 * The device's text size and font, shared by every mounted control (Timeline and Bulk edit read the
 * same value). Writing applies at once: the <html> attributes change, which the CSS reads.
 */
const listeners = new Set<() => void>();
let cached: { raw: string | null; prefs: TypePrefs } | null = null;
/** Set when storage refuses a write: the choice holds for this page only. */
let unsaved: TypePrefs | null = null;

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(TYPE_PREFS_KEY);
  } catch {
    return null;
  }
}

function snapshot(): TypePrefs {
  if (unsaved) return unsaved;
  const raw = readRaw();
  if (!cached || cached.raw !== raw) cached = { raw, prefs: parseTypePrefs(raw) };
  return cached.prefs;
}

export function applyTypePrefs(prefs: TypePrefs, root: HTMLElement = document.documentElement): void {
  if (prefs.size === 0) root.removeAttribute('data-tc-size');
  else root.setAttribute('data-tc-size', String(prefs.size));
  // Set only for a picked font: without it the CSS gives each surface its own default.
  if (prefs.font) root.setAttribute('data-tc-font', prefs.font);
  else root.removeAttribute('data-tc-font');
}

/** Applies what this device has saved (or the default) to <html>. */
export function applyStoredTypePrefs(): void {
  applyTypePrefs(snapshot());
}

export function setTypePrefs(prefs: TypePrefs): void {
  const raw = serializeTypePrefs(prefs);
  try {
    window.localStorage.setItem(TYPE_PREFS_KEY, raw);
    cached = { raw, prefs };
    unsaved = null;
  } catch {
    // Storage blocked: the choice still applies for this page.
    unsaved = prefs;
  }
  applyTypePrefs(prefs);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab of this device changed it.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== TYPE_PREFS_KEY) return;
    applyTypePrefs(snapshot());
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useTypePrefs(): TypePrefs {
  return useSyncExternalStore(subscribe, snapshot, () => DEFAULT_TYPE_PREFS);
}
