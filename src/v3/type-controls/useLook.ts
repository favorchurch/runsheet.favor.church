'use client';

import { useSyncExternalStore } from 'react';
import { DEFAULT_LOOK, LOOK_KEY, type Look } from './look';

/**
 * The look in effect is whatever <html data-look> says: the boot script sets it from this device's
 * saved choice before paint, and setLook keeps it and the saved choice in step. Reading the attribute
 * (not storage) keeps every mounted control right when storage is blocked, and when a fixture sets it.
 */
function snapshot(): Look {
  return document.documentElement.getAttribute('data-look') === 'classic' ? 'classic' : DEFAULT_LOOK;
}

function subscribe(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-look'] });
  return () => observer.disconnect();
}

export function applyLook(look: Look, root: HTMLElement = document.documentElement): void {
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
