'use client';

import { useSyncExternalStore } from 'react';
import { DEFAULT_LOOK, LOOK_KEY, LOOK_STATE_KEY, parseLook, type Look } from './look';

/**
 * The look in effect is whatever <html data-look> says: the boot script sets it from this device's
 * saved choice before paint, and setLook keeps it and the saved choice in step. Reading the attribute
 * (not storage) keeps every mounted control right when storage is blocked, and when a fixture sets it.
 */
export function snapshot(): Look {
  return document.documentElement.getAttribute('data-look') === 'classic' ? 'classic' : DEFAULT_LOOK;
}

function subscribe(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-look'] });
  return () => observer.disconnect();
}

/** Puts the look on <html> and records it as the look in effect, which the boot script keeps on <html> through a hydration failure. */
/** The look saved on this device; Green when nothing is saved or storage is blocked. */
export function savedLook(): Look {
  try {
    return parseLook(window.localStorage.getItem(LOOK_KEY));
  } catch {
    return DEFAULT_LOOK;
  }
}

export function applyLook(look: Look, root: HTMLElement = document.documentElement): void {
  if (root === document.documentElement) (window as unknown as Record<string, Look>)[LOOK_STATE_KEY] = look;
  if (look === 'classic') root.setAttribute('data-look', 'classic');
  else root.removeAttribute('data-look');
}

/** Applies the look at once, no reload, and saves it on this device. A blocked store keeps it for this page. */
export function setLook(look: Look): void {
  try {
    window.localStorage.setItem(LOOK_KEY, look);
  } catch {
    // Storage blocked: the choice still applies for this page.
  }
  applyLook(look);
}

export function useLook(): Look {
  return useSyncExternalStore(subscribe, snapshot, () => DEFAULT_LOOK);
}
