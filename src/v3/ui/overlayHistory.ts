'use client';

import { useEffect, useRef } from 'react';

/**
 * Back closes the top overlay (issue 342, F3 and F4). An open overlay (the activity editor, a sheet, a
 * dialog) is one history entry at the same address. The phone's or browser's Back pops it and closes
 * the overlay, so the page and view under it stay as they were. Close, Done, Escape and the scrim close
 * the overlay and go back over its entry silently, so the next Back leaves the page as usual.
 */

/** Marks an overlay's history entry. */
export const OVERLAY_KEY = '__runsheetOverlay';
/** Fired when a Back or Forward step only opened or closed an overlay (Home ignores such a step). */
export const OVERLAY_STEP_EVENT = 'runsheet:overlay-step';

interface Entry {
  id: string;
  close: () => void;
  /** Closed by Back: its entry is gone already. */
  popped: boolean;
  /** Its cleanup is waiting to go back (cancelled when strict mode runs the effect again). */
  timer: number | undefined;
}

const stack: Entry[] = [];
/** Steps this module made itself with history.back(). */
let silent = 0;
/** True while the current popstate is an overlay step (cleared after it). */
let overlayStep = false;
/** A navigation away was started with an overlay open: its close must not go back. */
let leaving = false;
let leavingTimer: number | undefined;
const LEAVING_MS = 1000;
let listening = false;
let seq = 0;

function stateOf(): Record<string, unknown> {
  const state: unknown = window.history.state;
  return state && typeof state === 'object' ? (state as Record<string, unknown>) : {};
}

/** History state without the app router's own keys, so the router copies them back in (see compareReturn). */
function ownState(): Record<string, unknown> {
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(stateOf())) if (key !== '__NA' && key !== '__PRIVATE_NEXTJS_INTERNALS_TREE') rest[key] = value;
  return rest;
}

function markStep() {
  overlayStep = true;
  window.dispatchEvent(new Event(OVERLAY_STEP_EVENT));
  window.setTimeout(() => {
    overlayStep = false;
  }, 0);
}

/** Whether the popstate being handled only opened or closed an overlay. */
export function isOverlayStep(): boolean {
  return overlayStep;
}

/**
 * Call just before a control inside an overlay navigates to another page: the overlay's entry stays
 * behind instead of being popped, so the navigation is never undone. Back later steps over it.
 */
export function leavingWithOverlay(): void {
  leaving = true;
  window.clearTimeout(leavingTimer);
  // Long enough for the overlay's close to commit, even inside a transition.
  leavingTimer = window.setTimeout(() => {
    leaving = false;
  }, LEAVING_MS);
}

function onPop() {
  if (silent > 0) {
    silent -= 1;
    markStep();
    return;
  }
  const at = stateOf()[OVERLAY_KEY];
  let closed = false;
  // Every overlay above the entry Back arrived at closes, innermost first.
  while (stack.length > 0 && stack[stack.length - 1].id !== at) {
    const top = stack.pop()!;
    top.popped = true;
    top.close();
    closed = true;
  }
  if (closed) {
    markStep();
    return;
  }
  // An overlay's entry with no overlay open (left behind by a navigation or a reload): step over it.
  if (typeof at === 'string' && !stack.some((entry) => entry.id === at)) {
    silent += 1;
    markStep();
    window.history.back();
  }
}

export function listen() {
  if (listening) return;
  listening = true;
  window.addEventListener('popstate', onPop);
  // A reload keeps the entry's state: an overlay that is no longer open leaves no mark on it.
  if (OVERLAY_KEY in stateOf()) {
    const state = { ...stateOf() };
    delete state[OVERLAY_KEY];
    window.history.replaceState(state, '');
  }
}

/** Gives an overlay its own history entry while `open`; Back calls `onBack` to close it. */
export function useOverlayHistory(open: boolean, onBack: () => void): void {
  const backRef = useRef(onBack);
  backRef.current = onBack;
  const entryRef = useRef<Entry | null>(null);

  useEffect(() => {
    if (!open) return;
    listen();
    let entry = entryRef.current;
    if (entry && entry.timer !== undefined) {
      // Strict mode ran this effect again at once: keep the same entry.
      window.clearTimeout(entry.timer);
      entry.timer = undefined;
    } else {
      seq += 1;
      entry = { id: 'o' + seq + '-' + Date.now().toString(36), close: () => backRef.current(), popped: false, timer: undefined };
      entryRef.current = entry;
      stack.push(entry);
      window.history.pushState({ ...ownState(), [OVERLAY_KEY]: entry.id }, '', window.location.href);
    }
    const mine = entry;
    return () => {
      const left = leaving;
      mine.timer = window.setTimeout(() => {
        mine.timer = undefined;
        if (entryRef.current === mine) entryRef.current = null;
        const at = stack.indexOf(mine);
        if (at !== -1) stack.splice(at, 1);
        if (mine.popped || left || leaving) return;
        // Only the overlay whose entry is current goes back, so a page that moved on is never undone.
        if (stateOf()[OVERLAY_KEY] !== mine.id) return;
        silent += 1;
        window.history.back();
      }, 0);
    };
  }, [open]);
}

// Listening from the start puts this module's popstate handler ahead of every component's, so they
// can ask isOverlayStep() while handling the same Back.
if (typeof window !== 'undefined') listen();
