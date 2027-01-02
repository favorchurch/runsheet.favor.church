'use client';

import { createContext, useContext, useEffect, useRef } from 'react';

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
/** Fired when an overlay has taken its history entry as it opened, which the app router answers as it does a Back. */
export const OVERLAY_OPEN_EVENT = 'runsheet:overlay-open';
/**
 * True around an overlay that takes no history entry: the leave question, which must not drop the
 * Forward steps by pushing one (issue 542).
 */
export const NoOverlayEntry = createContext(false);

interface Entry {
  id: string;
  /** The address the overlay opened at. */
  href: string;
  close: () => void;
  /** False while the overlay refuses to close (a save running): Back then keeps it and its entry. */
  canClose: () => boolean;
  /** Another overlay that opened as this one closed took over its entry. */
  handedOver: boolean;
  /** Closed by Back: its entry is gone already. */
  popped: boolean;
  /** Its cleanup is waiting to go back (cancelled when strict mode runs the effect again). */
  timer: number | undefined;
}

const stack: Entry[] = [];
/** Overlays whose close is waiting to step back, by entry id. */
const closing = new Map<string, Entry>();
/** Steps this module made itself with history.back(). */
let silent = 0;
/** True while the current popstate is an overlay step (cleared after it). */
let overlayStep = false;
/** A navigation away was started with an overlay open: its close must not go back. */
let leaving = false;
let leavingTimer: number | undefined;
const LEAVING_MS = 1000;
/** Long enough for a slow browser's step back: one that never lands does not swallow what waits on it. */
const STEP_CAP_MS = 1000;
/** What waits for this module's own step to land. Only the latest is kept. */
let waiting: (() => void) | null = null;
let waitingCap: number | undefined;
/** What else waits for the step (onceStepsLand): unlike `waiting`, every one runs. */
const onLanded = new Set<() => void>();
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

/** The pathname of an href: an overlay belongs to its page, whatever the query says (views, Roster tabs). */
function pageOf(href: string): string {
  return new URL(href, 'http://runsheet.local').pathname;
}

/**
 * A history state to push for a new step taken while an overlay is open: without the overlay's mark, so
 * the new entry is a page step and the overlay's close never steps back over it.
 */
export function withoutOverlay(state: unknown): Record<string, unknown> {
  const rest: Record<string, unknown> = state && typeof state === 'object' ? { ...(state as Record<string, unknown>) } : {};
  delete rest[OVERLAY_KEY];
  return rest;
}

/**
 * The current entry stops being the open overlay's (a feature marks it as a place to come back to, as
 * leaving compare does): the mark goes, and the overlay's close no longer steps back.
 */
export function releaseOverlayEntry(): void {
  const at = stateOf()[OVERLAY_KEY];
  if (typeof at !== 'string') return;
  const entry = stack.find((item) => item.id === at);
  if (entry) entry.handedOver = true;
  window.history.replaceState(withoutOverlay(window.history.state), '', window.location.href);
}

function markStep() {
  overlayStep = true;
  window.dispatchEvent(new Event(OVERLAY_STEP_EVENT));
  window.setTimeout(() => {
    overlayStep = false;
  }, 0);
}

/** Whether the next popstate is this module stepping back over a closed overlay's entry. */
export function silentStepPending(): boolean {
  return silent > 0;
}

/** Whether the popstate being handled only opened or closed an overlay. */
export function isOverlayStep(): boolean {
  return overlayStep;
}

/** A closed overlay is still to step back over its entry, or that step has not landed yet. */
const stepPending = () => silent > 0 || closing.size > 0;

function runWaiting(): void {
  const action = waiting;
  waiting = null;
  window.clearTimeout(waitingCap);
  action?.();
}

function runIfLanded(): void {
  if (stepPending()) return;
  for (const run of [...onLanded]) run();
  runWaiting();
}

/**
 * Runs `action` at once when no closed overlay is still stepping back. Otherwise it runs once that step
 * has landed and every popstate listener, the app router's too, has heard it: a history entry added
 * before then would be the one the step leaves. A later call replaces one still waiting. Returns the
 * way to drop it.
 */
export function afterOverlayStep(action: () => void): () => void {
  waiting = action;
  window.clearTimeout(waitingCap);
  if (stepPending()) waitingCap = window.setTimeout(runWaiting, STEP_CAP_MS);
  else runWaiting();
  return () => {
    if (waiting === action) waiting = null;
  };
}

/**
 * Runs `action` once a step back due now has landed, for work such a step must not find in flight, as a server
 * action: the app router then loads the page anew. Every caller's runs, and none takes the place of what waits in
 * afterOverlayStep. It looks a microtask later, so an overlay closing in the same commit counts. Leaving the page
 * runs it at once.
 */
export function onceStepsLand(action: () => void): void {
  queueMicrotask(() => {
    if (!stepPending()) return action();
    const run = () => {
      onLanded.delete(run);
      window.clearTimeout(cap);
      window.removeEventListener('pagehide', run);
      action();
    };
    const cap = window.setTimeout(run, STEP_CAP_MS);
    onLanded.add(run);
    window.addEventListener('pagehide', run);
  });
}

/**
 * The app router rewrites the current entry without any key of ours when a server answer comes late.
 * An open overlay's entry keeps its mark, so its close still steps back over it.
 */
function keepingMark(data: unknown, url?: string | URL | null): unknown {
  const at = stateOf()[OVERLAY_KEY];
  if (typeof at !== 'string' || (data && typeof data === 'object' && OVERLAY_KEY in data)) return data;
  if (closing.has(at) || !stack.some((entry) => entry.id === at && !entry.handedOver && !entry.popped)) return data;
  if (url != null && new URL(url, window.location.href).pathname !== window.location.pathname) return data;
  return { ...(data as object | null), [OVERLAY_KEY]: at };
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
    // After this event's other listeners.
    if (silent === 0) window.setTimeout(runIfLanded, 0);
    return;
  }
  const at = stateOf()[OVERLAY_KEY];
  const here = window.location.href;
  const page = pageOf(here);
  let closed = false;
  let samePage = false;
  // Every overlay above the entry Back arrived at closes, innermost first.
  while (stack.length > 0 && stack[stack.length - 1].id !== at) {
    const top = stack[stack.length - 1];
    if (pageOf(top.href) === page && !top.canClose()) {
      // It refuses to close (a save is running): it keeps its entry, so the next Back still closes it.
      window.history.pushState({ ...ownState(), [OVERLAY_KEY]: top.id }, '', here);
      samePage = true;
      break;
    }
    stack.pop();
    top.popped = true;
    top.close();
    closed = true;
    if (pageOf(top.href) === page) samePage = true;
  }
  // A Back that left the page (the header arrow going past an open overlay) is a real step, not an overlay one.
  if (samePage) {
    markStep();
    return;
  }
  if (closed) return;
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
  // Wrapped like the leave guard's own: whichever loads later calls the other.
  const replace = window.history.replaceState;
  window.history.replaceState = function replaceState(data: unknown, unused: string, url?: string | URL | null) {
    replace.call(window.history, keepingMark(data, url), unused, url);
  };
  // A reload keeps the entry's state: an overlay that is no longer open leaves no mark on it.
  if (OVERLAY_KEY in stateOf()) {
    const state = { ...stateOf() };
    delete state[OVERLAY_KEY];
    window.history.replaceState(state, '');
  }
}

/** How many overlays are open on this page: a Back that should leave the page steps past their entries. */
export function openOverlayCount(): number {
  const page = pageOf(window.location.href);
  return stack.filter((entry) => pageOf(entry.href) === page && !entry.popped && !entry.handedOver).length;
}

/**
 * Gives an overlay its own history entry while `open`; Back calls `onBack` to close it. `canClose`
 * false (a save running) keeps it open and its entry in place.
 */
export function useOverlayHistory(open: boolean, onBack: () => void, options: { canClose?: () => boolean } = {}): void {
  const backRef = useRef(onBack);
  backRef.current = onBack;
  const canCloseRef = useRef(options.canClose);
  canCloseRef.current = options.canClose;
  const entryRef = useRef<Entry | null>(null);
  const off = useContext(NoOverlayEntry);

  useEffect(() => {
    if (!open || off) return;
    listen();
    let entry = entryRef.current;
    if (entry && entry.timer !== undefined) {
      // Strict mode ran this effect again at once: keep the same entry.
      window.clearTimeout(entry.timer);
      entry.timer = undefined;
      closing.delete(entry.id);
    } else {
      seq += 1;
      entry = {
        id: 'o' + seq + '-' + Date.now().toString(36),
        href: window.location.href,
        close: () => backRef.current(),
        canClose: () => canCloseRef.current?.() ?? true,
        handedOver: false,
        popped: false,
        timer: undefined,
      };
      entryRef.current = entry;
      stack.push(entry);
      const current = stateOf()[OVERLAY_KEY];
      const previous = typeof current === 'string' ? closing.get(current) : undefined;
      if (previous && previous.href === entry.href) {
        // An overlay closing in this same moment hands its entry over, so no dead step is left behind.
        previous.handedOver = true;
        window.history.replaceState({ ...ownState(), [OVERLAY_KEY]: entry.id }, '', window.location.href);
      } else {
        window.history.pushState({ ...ownState(), [OVERLAY_KEY]: entry.id }, '', window.location.href);
      }
      window.dispatchEvent(new Event(OVERLAY_OPEN_EVENT));
    }
    const mine = entry;
    return () => {
      const left = leaving;
      closing.set(mine.id, mine);
      mine.timer = window.setTimeout(() => {
        mine.timer = undefined;
        closing.delete(mine.id);
        if (entryRef.current === mine) entryRef.current = null;
        const at = stack.indexOf(mine);
        if (at !== -1) stack.splice(at, 1);
        // Only the overlay whose entry is current goes back, so a page that moved on is never undone.
        if (mine.popped || mine.handedOver || left || leaving || stateOf()[OVERLAY_KEY] !== mine.id) return runIfLanded();
        silent += 1;
        window.history.back();
      }, 0);
    };
  }, [open, off]);
}

// Listening from the start puts this module's popstate handler ahead of every component's, so they
// can ask isOverlayStep() while handling the same Back.
if (typeof window !== 'undefined') listen();
