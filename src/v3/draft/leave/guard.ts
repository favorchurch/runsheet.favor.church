/**
 * The leave guard (issue 542, D5): while a screen has unsaved changes, every way out asks first. Links are
 * caught at the document, browser Back and Forward at popstate (before the app router hears it), app
 * navigation at the router the shell provides, and closing the tab by the browser's own warning. It sends
 * nothing itself. With nothing unsaved it lets everything through.
 */
import { BACK_PARAM, RETURN_PARAM } from '@/v3/workspace/compareReturn';
import { leavingWithOverlay, openOverlayCount, silentStepPending } from '@/v3/ui/overlayHistory';

/** A history entry's place in this tab, so a Back or Forward can be undone and then repeated. */
export const STEP_KEY = '__v3Step';
const HOLD_MS = 400;
const USER_INPUT = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

export interface LeaveScreen {
  dirty: () => boolean;
  /** Resolves false when the save failed: the person then stays. */
  save: () => Promise<boolean>;
  discard: () => void | Promise<void>;
  /** Set once the person answered, until the screen reports a change of `dirty`. */
  released: boolean;
  /** True for an address where its changes wait unlost: another service of the same day (issue 670). */
  keeps?: (href: string) => boolean;
  /** Its service is not on screen: it is asked about only when a way out leaves the day. */
  kept?: { channelId: number; name: string; count: () => number };
}

export interface Pending {
  id: number;
  screen: LeaveScreen;
  action: () => void;
  /** The answer being carried out. */
  running: 'save' | 'discard' | null;
  /** The way out closes this screen only: what lies under it is not asked about. */
  own?: boolean;
  /** The address the way out leads to, where it is one. */
  to?: string;
}

const screens: LeaveScreen[] = [];
const listeners = new Set<() => void>();
let pending: Pending | null = null;
let seq = 0;

/** The entry on screen: its step number, its address and the last scroll position. */
let position = 0;
let address = '';
let lastY = 0;
/** Ends the hold on the scroll position; null when there is none. */
let releaseScroll: (() => void) | null = null;
/** Set while a Back or Forward that would leave is being undone, with what to do once it is. */
let returning = false;
let afterReturn: (() => void) | null = null;

/**
 * The screen to ask: the one opened last that has unsaved changes. On the way `to` an address, those it keeps are
 * not asked about; without one the person stays in this service, which a kept one has nothing to do with.
 */
function dirtyScreen(to?: string): LeaveScreen | undefined {
  for (let i = screens.length - 1; i >= 0; i -= 1) {
    const screen = screens[i];
    if (screen.released || (to === undefined ? screen.kept : screen.keeps?.(to)) || !screen.dirty()) continue;
    return screen;
  }
  return undefined;
}

/**
 * What an address shows: path and query. The hash and compare's two history marks are not another place, nor is
 * the Runsheet tab naming the service it chose itself as one the person chose.
 */
function placeOf(href: string): string {
  const url = new URL(href, window.location.href);
  url.searchParams.delete(RETURN_PARAM);
  url.searchParams.delete(BACK_PARAM);
  const auto = url.searchParams.get('autoService');
  url.searchParams.delete('autoService');
  if (auto !== null && !url.searchParams.has('service')) url.searchParams.set('service', auto);
  url.searchParams.sort();
  return url.origin + url.pathname + '?' + url.searchParams.toString();
}

export function hasUnsaved(to?: string): boolean {
  return dirtyScreen(to) !== undefined;
}

/** True when there are unsaved changes and `href` is somewhere else. */
export function wouldLose(href: string): boolean {
  return placeOf(href) !== placeOf(window.location.href) && hasUnsaved(href);
}

function setPending(next: Pending | null) {
  pending = next;
  listeners.forEach((listener) => listener());
}

export function getPending(): Pending | null {
  return pending;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Runs `action` at once when nothing is unsaved. Otherwise asks, and runs it after Discard or a save. */
export function askToLeave(action: () => void, to?: string): void {
  const screen = dirtyScreen(to);
  if (!screen) {
    action();
    return;
  }
  // Asked again while the question is open: the latest destination wins.
  setPending(pending?.screen === screen ? { ...pending, action, own: false, to } : { id: (seq += 1), screen, action, running: null, to });
}

/**
 * As askToLeave, about one screen: for a way out that closes that screen and nothing else (a sheet over an
 * editor with its own unsaved changes, which stay where they are).
 */
export function askScreen(screen: LeaveScreen, action: () => void): void {
  if (screen.released || !screen.dirty()) {
    action();
    return;
  }
  setPending(pending?.screen === screen ? { ...pending, action, own: true } : { id: (seq += 1), screen, action, running: null, own: true });
}

/** What the person asked for, once the screen that was asked about is settled. */
function goOn({ action, own, to }: Pending): void {
  if (own) action();
  else askToLeave(action, to);
}

/**
 * Holds the scroll position for a moment, until the person does something. Putting it back once is not enough:
 * handing focus back to a field moves the page, and WebKit restores a history entry's own scroll after popstate.
 */
export function holdScroll() {
  releaseScroll?.();
  const y = lastY;
  const until = performance.now() + HOLD_MS;
  let frame = 0;
  const stop = () => {
    window.cancelAnimationFrame(frame);
    USER_INPUT.forEach((type) => window.removeEventListener(type, stop, true));
    releaseScroll = null;
  };
  const step = () => {
    if (window.scrollY !== y) window.scrollTo(0, y);
    if (performance.now() < until) frame = window.requestAnimationFrame(step);
    else stop();
  };
  // Capture: added while a key press is being handled, this does not hear that same press.
  USER_INPUT.forEach((type) => window.addEventListener(type, stop, { capture: true, passive: true }));
  releaseScroll = stop;
  frame = window.requestAnimationFrame(step);
}

/** Ends the hold at once: for a screen that has something to show after a save that failed. */
export function endScrollHold() {
  releaseScroll?.();
}

/** Closes the question and leaves the person where they were. */
function stay() {
  holdScroll();
  setPending(null);
}

/**
 * The screen has nothing unsaved any more while its question is open: a Save that was on its way when the
 * person asked to leave has answered. There is nothing left to ask, so they go on.
 */
export function nothingLeft(screen: LeaveScreen): void {
  if (pending?.screen !== screen || pending.running || screen.dirty()) return;
  const asked = pending;
  setPending(null);
  goOn(asked);
}

export function keepEditing(): void {
  // A discard on its way cannot be taken back, so there is nothing left to keep editing.
  if (pending && pending.running !== 'discard') stay();
}

async function answer(id: number, running: 'save' | 'discard', settle: (screen: LeaveScreen) => Promise<boolean>): Promise<void> {
  const asked = pending;
  if (asked?.id !== id || asked.running) return;
  setPending({ ...asked, running });
  const done = await settle(asked.screen).catch(() => false);
  // Keep editing while it ran: nothing more happens.
  if (pending?.id !== id) return;
  if (!done) {
    stay();
    return;
  }
  const latest = pending;
  setPending(null);
  releaseScroll?.();
  asked.screen.released = true;
  goOn(latest);
}

export function saveAndLeave(id: number): Promise<void> {
  // Async, so a save that throws at once is a failed save too.
  return answer(id, 'save', async (screen) => screen.save());
}

export function discardAndLeave(id: number): Promise<void> {
  return answer(id, 'discard', async (screen) => {
    await screen.discard();
    return true;
  });
}

function warn(event: BeforeUnloadEvent) {
  if (!screens.some((screen) => !screen.released && screen.dirty())) return;
  event.preventDefault();
  event.returnValue = '';
}

/** The browser's warning is listened for only while something is unsaved (a listener costs the page its cache). */
export function screenChanged(): void {
  if (screens.some((screen) => screen.dirty())) window.addEventListener('beforeunload', warn);
  else window.removeEventListener('beforeunload', warn);
}

export function register(screen: LeaveScreen): () => void {
  screens.push(screen);
  screenChanged();
  return () => {
    screens.splice(screens.indexOf(screen), 1);
    // A screen that closes itself by saving or discarding (an editor) has still been answered.
    if (pending?.screen === screen && !pending.running) setPending(null);
    screenChanged();
  };
}

/** An open sheet keeps its history entry when the page is left from inside it, so its close never undoes the move. */
export function leaveOverlays(): void {
  if (openOverlayCount() > 0) leavingWithOverlay();
}

/** Goes on once a step being undone has landed, so the next one is counted from the right entry. */
function whenBack(action: () => void) {
  if (returning) afterReturn = action;
  else action();
}

function onClick(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = event.target instanceof Element ? event.target : null;
  const anchor = target?.closest<HTMLAnchorElement>('a[href]');
  if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return;
  // A link to the page on screen that only scrolls it (the shell's Runsheet tab).
  if (anchor.hasAttribute('data-keeps-page')) return;
  // A link in text being typed does not navigate.
  if (anchor.closest('[contenteditable]:not([contenteditable="false"])')) return;
  if (!/^https?:$/.test(anchor.protocol) || !wouldLose(anchor.href)) return;
  event.preventDefault();
  event.stopPropagation();
  askToLeave(() => {
    leaveOverlays();
    // The same click again, so the link does what it would have done (a step back, a router push, a full load).
    if (anchor.isConnected) anchor.click();
    else window.location.assign(anchor.href);
  }, anchor.href);
}

function stepOf(state: unknown): number | undefined {
  const step = state && typeof state === 'object' ? (state as Record<string, unknown>)[STEP_KEY] : undefined;
  return typeof step === 'number' ? step : undefined;
}

function arrived(step: number | undefined) {
  position = step ?? position;
  address = window.location.href;
}

function onPop(event: PopStateEvent) {
  const step = stepOf(window.history.state);
  // A sheet closing on screen takes its own entry back: not a way out.
  if (silentStepPending()) {
    arrived(step);
    return;
  }
  if (returning) {
    event.stopImmediatePropagation();
    if (step !== undefined && step !== position) {
      window.history.go(position - step);
      return;
    }
    returning = false;
    const next = afterReturn;
    afterReturn = null;
    if (next) {
      next();
      return;
    }
    window.scrollTo(0, lastY);
    holdScroll();
    return;
  }
  const there = window.location.href;
  const leaves = placeOf(there) !== placeOf(address);
  // Back with the question (or a sheet under it) open answers Keep editing.
  const dismisses = pending !== null && (leaves || openOverlayCount() > 0);
  if (!dismisses && (!leaves || !hasUnsaved(there))) {
    arrived(step);
    return;
  }
  // The place as Back was pressed, before the browser moves the page to the other entry's own: the event of the
  // person's last scroll may not have come yet.
  if (!pending && !releaseScroll) lastY = window.scrollY;
  // Nothing else hears this step: it is undone, and repeated only if the person chooses to leave.
  event.stopImmediatePropagation();
  const to = step ?? position - 1;
  returning = true;
  afterReturn = null;
  window.history.go(position - to);
  if (dismisses) keepEditing();
  else askToLeave(() => whenBack(() => window.history.go(to - position)), there);
}

/** Numbers every history entry this app writes, without adding any. */
function numbered(data: unknown, step: number): unknown {
  if (data && typeof data === 'object') return { ...data, [STEP_KEY]: step };
  // A null state stays null: the app router reloads the page on a state that is not its own.
  return data;
}

function install() {
  const { history } = window;
  const push = history.pushState;
  const replace = history.replaceState;
  history.pushState = function pushState(data: unknown, unused: string, url?: string | URL | null) {
    const step = (stepOf(history.state) ?? position) + 1;
    push.call(history, numbered(data, step), unused, url);
    arrived(step);
  };
  history.replaceState = function replaceState(data: unknown, unused: string, url?: string | URL | null) {
    const step = stepOf(history.state) ?? position;
    replace.call(history, numbered(data, step), unused, url);
    arrived(step);
  };
  arrived(stepOf(history.state));
  if (history.state && typeof history.state === 'object') history.replaceState(history.state, '');
  lastY = window.scrollY;
  window.addEventListener(
    'scroll',
    () => {
      // Not the person's scrolls: while a step is undone, the question is open or the position is held.
      if (!returning && !pending && !releaseScroll && window.location.href === address) lastY = window.scrollY;
    },
    { passive: true },
  );
  // Capture, so this runs before later listeners. Not before all of them: Chromium has been seen to run a
  // window listener added earlier (the overlay's) first.
  window.addEventListener('popstate', onPop, true);
  document.addEventListener('click', onClick, true);
}

if (typeof window !== 'undefined') install();
