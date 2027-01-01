/**
 * Back to compare (issue 330, Gold Stamped Rev 1, section 7). Leaving compare by a heading's Edit icon
 * or by an activity's time is a real history step: the compare view is remembered with the entry it
 * leaves (service, the services toggled on, scroll position, the activity whose time was pressed), so
 * the header's Back arrow and the browser's own Back both return to that same compare.
 *
 * Two query parameters tie the steps together, each naming one remembered compare in this tab's
 * session storage:
 * - `compare=<key>` on the compare entry that was left: arriving there puts that compare back.
 * - `back=<key>` on the entry that was opened from it: its Back arrow reads "Back to compare" and goes
 *   back one step.
 * A key that this tab no longer remembers (a new tab, a copied link, a session that ended) is ignored,
 * so Back falls back to its usual target and never leaves the app.
 */
import type { CompareService } from '@/v3/actions/compareModel';
import { releaseOverlayEntry, withoutOverlay } from '@/v3/ui/overlayHistory';

export const COMPARE_RETURN_STORE = 'runsheet.compareReturn.v1';
/** On the compare entry: arriving there restores the remembered compare. */
export const RETURN_PARAM = 'compare';
/** On the entry opened from compare: Back goes back to it. */
export const BACK_PARAM = 'back';
/** How many remembered compares a tab keeps. */
const KEEP = 20;
/** Fired after this module changes the address, so a Back arrow can read it again. */
export const HISTORY_EVENT = 'runsheet:history';

export interface CompareReturn {
  key: string;
  /** The service whose compare was left. */
  from: number;
  /** The service that was opened (the same one when its own column was used). */
  to: number;
  /** The compare entry's own address: Back's link (a new tab from it opens that service). */
  href: string;
  /** The other services that were toggled on, in order. */
  with: CompareService[];
  /** The page's scroll position when compare was left. */
  scrollY: number;
  /** The activity whose start time was pressed, in the service whose column it was in. */
  at?: { channelId: number; activityId: number; title: string };
  /** The control compare was left from (its data-cmp-return), so focus returns there. */
  control?: string;
  /** "10AM" and "4PM": what the announcement on return names. */
  selfName: string;
  otherNames: string[];
  /** When it was left (milliseconds), so the oldest are dropped first. */
  savedAt: number;
}

type Store = Record<string, CompareReturn>;

function readStore(): Store {
  try {
    const raw = window.sessionStorage.getItem(COMPARE_RETURN_STORE);
    const value: unknown = raw ? JSON.parse(raw) : {};
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Store) : {};
  } catch {
    return {};
  }
}

function writeStore(store: Store): boolean {
  try {
    window.sessionStorage.setItem(COMPARE_RETURN_STORE, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

/** Forgets every remembered compare of this tab (sign-out). */
export function clearCompareReturns(): void {
  try {
    window.sessionStorage.removeItem(COMPARE_RETURN_STORE);
  } catch {
    // Storage is unavailable: nothing was remembered.
  }
}

/** A short random key, unique within the tab. */
export function newReturnKey(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Remembers a compare that is being left. False when this tab cannot store it (Back then keeps its usual target). */
export function saveCompareReturn(entry: CompareReturn): boolean {
  const store = readStore();
  store[entry.key] = entry;
  const keys = Object.keys(store).sort((a, b) => (store[a].savedAt ?? 0) - (store[b].savedAt ?? 0));
  for (const key of keys.slice(0, Math.max(0, keys.length - KEEP))) delete store[key];
  return writeStore(store);
}

export function readCompareReturn(key: string | null | undefined): CompareReturn | null {
  if (!key) return null;
  const entry = readStore()[key];
  return entry && typeof entry.from === 'number' && typeof entry.to === 'number' && Array.isArray(entry.with) ? entry : null;
}

/** The address with one query parameter set, or removed with null. Keeps the path, the rest of the query and the hash. */
export function withParam(href: string, name: string, value: string | null): string {
  const url = new URL(href, 'http://runsheet.local');
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  return url.pathname + url.search + url.hash;
}

function currentHref(): string {
  return window.location.pathname + window.location.search + window.location.hash;
}

function param(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

/**
 * The history state without the router's own keys: handed to pushState or replaceState so the app
 * router copies its keys back in and follows the new address.
 */
function ownState(): Record<string, unknown> {
  const state: unknown = window.history.state;
  if (!state || typeof state !== 'object') return {};
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(state)) if (key !== '__NA' && key !== '__PRIVATE_NEXTJS_INTERNALS_TREE') rest[key] = value;
  return rest;
}

function changed() {
  window.dispatchEvent(new Event(HISTORY_EVENT));
}

/** Rewrites the current history entry's address (no new step). */
export function replaceAddress(href: string): void {
  if (href === currentHref()) return;
  window.history.replaceState(ownState(), '', href);
  changed();
}

/** Adds a history step at a new address in this same page (the service's own column). */
export function pushAddress(href: string): void {
  window.history.pushState(withoutOverlay(ownState()), '', href);
  changed();
}

/**
 * Remembers the compare being left and marks the current history entry as that compare. Returns the
 * key for the step that leaves it, or null when this tab cannot remember it (then nothing is marked and
 * Back keeps its usual target).
 */
export function rememberCompare(entry: Omit<CompareReturn, 'key' | 'href' | 'savedAt'>): string | null {
  const key = newReturnKey();
  const href = withParam(currentHref(), RETURN_PARAM, key);
  if (!saveCompareReturn({ ...entry, key, href, savedAt: Date.now() })) return null;
  // With the activity editor open beside compare, this entry is the editor's: it becomes the compare's
  // own entry, so Back from the next page lands on it instead of stepping over it (review R1 on #376).
  releaseOverlayEntry();
  replaceAddress(href);
  return key;
}

/** Leaving compare for this same service's timeline (its own column) is a history step too. */
export function stepToOwnTimeline(key: string): void {
  // The step is the timeline: the address stops naming compare (issue 336).
  pushAddress(withParam(withParam(withParam(withParam(currentHref(), RETURN_PARAM, null), 'view', null), 'with', null), BACK_PARAM, key));
}

/** The compare remembered for this entry, when it belongs to this service. */
export function compareToRestore(channelId: number): CompareReturn | null {
  const entry = readCompareReturn(param(RETURN_PARAM));
  return entry && entry.from === channelId ? entry : null;
}

/**
 * The compare this entry was opened from, when this tab still remembers it and there is a step to go
 * back to. Null otherwise: Back keeps its usual target.
 */
export function compareToReturnTo(channelId: number): CompareReturn | null {
  const entry = readCompareReturn(param(BACK_PARAM));
  if (!entry || entry.to !== channelId || window.history.length < 2) return null;
  return entry;
}

/** Drops this entry's compare mark once that compare is no longer shown (a reload then opens the timeline). */
export function clearCompareMark(): void {
  if (param(RETURN_PARAM) === null) return;
  replaceAddress(withParam(currentHref(), RETURN_PARAM, null));
}

function list(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}

/** "Back in compare, 10AM with 4PM, at Fast Songs." (without the "at" part when the Edit icon was used). */
export function backInCompareText(entry: Pick<CompareReturn, 'selfName' | 'otherNames' | 'at'>): string {
  const pair = entry.otherNames.length > 0 ? `${entry.selfName} with ${list(entry.otherNames)}` : entry.selfName;
  return `Back in compare, ${pair}${entry.at ? `, at ${entry.at.title}` : ''}.`;
}

/** Subscribes to this page's address changes: the browser's Back and Forward, and the steps above. */
export function subscribeAddress(listener: () => void): () => void {
  window.addEventListener('popstate', listener);
  window.addEventListener(HISTORY_EVENT, listener);
  return () => {
    window.removeEventListener('popstate', listener);
    window.removeEventListener(HISTORY_EVENT, listener);
  };
}

/** How long the "You were here" mark stays on the band compare was left from. */
export const HERE_MS = 4000;
