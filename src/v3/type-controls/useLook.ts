'use client';

import { useLayoutEffect, useSyncExternalStore } from 'react';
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

/** The look saved on this device; Rosemary (stored as green) when nothing is saved or storage is blocked. */
export function savedLook(): Look {
  try {
    return parseLook(window.localStorage.getItem(LOOK_KEY));
  } catch {
    return DEFAULT_LOOK;
  }
}

/** Puts the look on <html> and records it as the look in effect, which the boot script keeps on <html> through a hydration failure. */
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

/**
 * Puts the look in effect on <html> and on every theme-color tag: the one a boot script already recorded
 * on window, else the one saved on this device (Rosemary when storage is blocked).
 */
export function restoreLook(themeColors: Record<Look, string>): void {
  const inEffect = (window as unknown as Record<string, Look | undefined>)[LOOK_STATE_KEY];
  const look = inEffect ?? savedLook();
  applyLook(look);
  document.querySelectorAll('meta[name="theme-color"]').forEach((tag) => tag.setAttribute('content', themeColors[look]));
}

/**
 * For a document React creates in the browser, where an inline boot script is inserted but never runs (a
 * route that fails on the server gives global-error this way). It restores the look before the first paint.
 */
export function useRestoredLook(themeColors: Record<Look, string>): void {
  useLayoutEffect(() => restoreLook(themeColors), [themeColors]);
}

export function useLook(): Look {
  return useSyncExternalStore(subscribe, snapshot, () => DEFAULT_LOOK);
}
