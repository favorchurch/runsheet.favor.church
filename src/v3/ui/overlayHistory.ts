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
  /** Opened while a closed overlay's step was still on its way back: its entry goes in once that has landed. */
  waits: boolean;
  /** Its cleanup is waiting to go back (cancelled when strict mode runs the effect again). */
  timer: number | undefined;
}

const stack: Entry[] = [];
/** Overlays whose close is waiting to step back, by entry id. */
const closing = new Map<string, Entry>();
/** The address of a page step its owner is done with, for the next overlay to take over (offerStep). */
let offered: string | null = null;
/** Steps this module made itself with history.back(). */
let silent = 0;
/** A step that has not landed by now was dropped by the browser (a page pushed meanwhile): nothing waits for it any longer. */
const LOST_MS = 2000;
let lostTimer: number | undefined;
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
/** What else waits for the step (onceStepsLand): unlike `waiting`, every one runs. Each holds how its cap is set. */
const onLanded = new Map<() => void, () => void>();
/** Server actions a step back waits for: one in flight at its popstate makes the app router load the page anew. */
const inFlight = new Set<Promise<void>>();
/** A step held this long is given up, never made: its popstate would still find the call in flight. */
const HOLD_CAP_MS = 5000;
/** The closed overlay whose step back waits for them. It stays in `closing`, and keeps its mark. */
let held: { entry: Entry; href: string; stays: boolean } | null = null;
let holdCap: number | undefined;
/** Overlays closed while a held entry lay above theirs, by id: stepped over once that step has landed. */
const under = new Map<string, Entry>();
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
  if (held?.entry.id === at) held.stays = true;
  window.history.replaceState(withoutOverlay(window.history.state), '', window.location.href);
}

/**
 * The current entry was a page step (the Table's open cell) that is over as an overlay opens: the overlay takes the
 * entry over instead of adding its own. Nothing steps back, so nothing waits for a step that may land late or not at all.
 * Null takes the offer back.
 */
export function offerStep(href: string | null): void {
  offered = href;
}

/**
 * history.back() over an entry this app put in, counted here: no overlay reads it as the person's Back, and one that
 * opens before it lands waits to put its own entry in. The Table's open cell takes its step back with it too.
 */
export function stepBackSilently(): void {
  silent += 1;
  window.clearTimeout(lostTimer);
  lostTimer = window.setTimeout(stepsLanded, LOST_MS);
  window.history.back();
}

/** No step is on its way any more: overlays that opened meanwhile put their entries in. */
function stepsLanded() {
  window.clearTimeout(lostTimer);
  silent = 0;
  stack.filter((entry) => entry.waits).forEach((entry) => placeEntry(entry));
  // After this event's other listeners.
  window.setTimeout(runIfLanded, 0);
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

/** The caps on what waits for a step. They count from the step, so none runs while it is held. */
function capWaits(): void {
  window.clearTimeout(waitingCap);
  if (waiting && !held) waitingCap = window.setTimeout(runWaiting, STEP_CAP_MS);
  for (const cap of onLanded.values()) cap();
}

/**
 * Keeps a closed overlay's step back waiting until `action`, a server action of its own, has settled. After
 * HOLD_CAP_MS that step is given up (giveUpHeld), and `action` still holds the later ones. Returns `action`.
 */
export function holdStepsFor<T>(action: Promise<T>): Promise<T> {
  const done = () => {
    inFlight.delete(settled);
    // A task later, once the app router has taken the answer.
    if (inFlight.size === 0 && held) window.setTimeout(releaseHeld, 0);
  };
  const settled: Promise<void> = action.then(done, done);
  inFlight.add(settled);
  return action;
}

/** Steps back over a closed overlay's entry, once nothing its popstate must not find in flight is left. */
function takeStep(entry: Entry): void {
  // One still held here has handed its entry on, or lies under this one.
  const earlier = endHold();
  if (earlier && !earlier.entry.handedOver) under.set(earlier.entry.id, earlier.entry);
  if (inFlight.size === 0) {
    closing.delete(entry.id);
    stepBackSilently();
    return;
  }
  closing.set(entry.id, entry);
  held = { entry, href: window.location.href, stays: false };
  holdCap = window.setTimeout(giveUpHeld, HOLD_CAP_MS);
  document.addEventListener('click', stayForLink, true);
  capWaits();
}

function endHold() {
  const was = held;
  if (!was) return null;
  held = null;
  window.clearTimeout(holdCap);
  document.removeEventListener('click', stayForLink, true);
  closing.delete(was.entry.id);
  return was;
}

function releaseHeld(): void {
  // One started since releases it as it ends.
  if (inFlight.size > 0) return;
  const was = endHold();
  if (!was) return;
  // Checked now: only while the closed overlay's entry is still the current one.
  if (was.stays || leaving || stateOf()[OVERLAY_KEY] !== was.entry.id) return runIfLanded();
  stepBackSilently();
  capWaits();
}

/** At the cap: the held step is never made, and what waits for it runs. */
function giveUpHeld(): void {
  // Its entry stays, as one released: no longer the overlay's, and the router hears of no navigation. One whose
  // step was already dropped for a navigation keeps its mark, so a later Back steps over it.
  if (held && !held.stays && stateOf()[OVERLAY_KEY] === held.entry.id) releaseOverlayEntry();
  endHold();
  runIfLanded();
}

/** A link to another page, followed while a step is held: that step would cancel it, so the entry stays. */
function stayForLink(event: MouseEvent): void {
  if (!held || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href]');
  // Compare's own links wait for the step themselves (afterOverlayStep).
  if (!anchor || anchor.matches('[data-cmp-return], [data-keeps-page], [download], [target="_blank"]')) return;
  if (new URL(anchor.href).pathname !== window.location.pathname) held.stays = true;
}

function runWaiting(): void {
  const action = waiting;
  waiting = null;
  window.clearTimeout(waitingCap);
  action?.();
}

function runIfLanded(): void {
  if (stepPending()) return;
  for (const run of [...onLanded.keys()]) run();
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
  if (stepPending()) capWaits();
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
    let timer: number | undefined;
    const run = () => {
      onLanded.delete(run);
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', run);
      action();
    };
    const cap = () => {
      window.clearTimeout(timer);
      if (!held) timer = window.setTimeout(run, STEP_CAP_MS);
    };
    cap();
    onLanded.set(run, cap);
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
  const next = url == null ? null : new URL(url, window.location.href);
  if (held?.entry.id === at) {
    // A held step's entry stays its overlay's only while it is rewritten where it is.
    if (held.stays || (next && next.href !== window.location.href)) return data;
  } else if (closing.has(at) || !stack.some((entry) => entry.id === at && !entry.handedOver && !entry.popped)) return data;
  if (next && next.pathname !== window.location.pathname) return data;
  return { ...(data as object | null), [OVERLAY_KEY]: at };
}

/**
 * Call just before a control inside an overlay navigates to another page: the overlay's entry stays
 * behind instead of being popped, so the navigation is never undone. Back later steps over it.
 */
export function leavingWithOverlay(): void {
  if (held) held.stays = true;
  leaving = true;
  window.clearTimeout(leavingTimer);
  // Long enough for the overlay's close to commit, even inside a transition.
  leavingTimer = window.setTimeout(() => {
    leaving = false;
  }, LEAVING_MS);
}

/** Gives an open overlay its entry: a closing one's, or the page step offered (`taken`), or a new one once no step is on its way. */
function placeEntry(entry: Entry, taken = false) {
  const current = stateOf()[OVERLAY_KEY];
  const previous = typeof current === 'string' ? closing.get(current) : undefined;
  entry.waits = false;
  if (taken || (previous && previous.href === entry.href)) {
    // An overlay closing in this same moment hands its entry over, so no dead step is left behind.
    if (previous) previous.handedOver = true;
    if (previous && held?.entry === previous) {
      endHold();
      window.setTimeout(runIfLanded, 0);
    }
    window.history.replaceState({ ...ownState(), [OVERLAY_KEY]: entry.id }, '', window.location.href);
  } else if (silent > 0) {
    entry.waits = true;
  } else {
    window.history.pushState({ ...ownState(), [OVERLAY_KEY]: entry.id }, '', window.location.href);
  }
}

function onPop(event: PopStateEvent) {
  if (silent > 0) {
    silent -= 1;
    markStep();
    const id = stateOf()[OVERLAY_KEY];
    const next = typeof id === 'string' ? under.get(id) : undefined;
    if (next) {
      under.delete(next.id);
      takeStep(next);
    }
    if (silent === 0) stepsLanded();
    return;
  }
  const at = stateOf()[OVERLAY_KEY];
  const here = window.location.href;
  // The person moved while a step was held: it is not made, and what waited to follow it is dropped, as their
  // move is the later of the two.
  const was = endHold();
  if (was) {
    waiting = null;
    window.clearTimeout(waitingCap);
    window.setTimeout(runIfLanded, 0);
    const next = typeof at === 'string' ? under.get(at) : undefined;
    under.clear();
    if (at !== was.entry.id && here === was.href) {
      // Their Back took that step. The router need not hear of it: with an action in flight it would load the
      // page anew. Writing the entry again tells the leave guard where it is.
      event.stopImmediatePropagation();
      window.history.replaceState(window.history.state, '');
      // It landed on the entry of an overlay closed under that one: that one is still stepped over.
      if (next) {
        markStep();
        takeStep(next);
        return;
      }
    }
  }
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
    markStep();
    stepBackSilently();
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
  // A closed one whose step is held still has its entry here.
  const waits = held && stateOf()[OVERLAY_KEY] === held.entry.id && pageOf(held.href) === page ? 1 : 0;
  return waits + stack.filter((entry) => pageOf(entry.href) === page && !entry.popped && !entry.handedOver).length;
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
        waits: false,
        timer: undefined,
      };
      entryRef.current = entry;
      stack.push(entry);
      const taken = offered === entry.href;
      offered = null;
      placeEntry(entry, taken);
      window.dispatchEvent(new Event(OVERLAY_OPEN_EVENT));
    }
    const mine = entry;
    return () => {
      const left = leaving;
      closing.set(mine.id, mine);
      mine.timer = window.setTimeout(() => {
        mine.timer = undefined;
        if (entryRef.current === mine) entryRef.current = null;
        const at = stack.indexOf(mine);
        if (at !== -1) stack.splice(at, 1);
        const current = stateOf()[OVERLAY_KEY];
        // Only the overlay whose entry is current goes back, so a page that moved on is never undone.
        if (mine.popped || mine.handedOver || left || leaving || current !== mine.id) {
          closing.delete(mine.id);
          // Under a held entry: it is stepped over once that one has been.
          if (!mine.popped && !mine.handedOver && held && current === held.entry.id) under.set(mine.id, mine);
          return runIfLanded();
        }
        takeStep(mine);
      }, 0);
    };
  }, [open, off]);
}

// Listening from the start puts this module's popstate handler ahead of every component's, so they
// can ask isOverlayStep() while handling the same Back.
if (typeof window !== 'undefined') listen();
