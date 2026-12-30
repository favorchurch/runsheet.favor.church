import { getCurrentAppRouterState } from 'next/dist/client/components/app-router-instance';
import type { PrefetchCacheEntry } from 'next/dist/client/components/router-reducer/router-reducer-types';

/*
 * The runsheets Home loaded ahead, as Next keeps them: full prefetches in the app router's memory, found by
 * the exact address a card opens. Next offers no way to ask what it holds, to take one back or to learn that
 * one failed, so this reads its prefetch cache. preloads.test.ts runs against the real router code, so a Next
 * upgrade that moves it fails there. Where the cache is not found, nothing is loaded ahead.
 */

/** As `staleTimes` in next.config.js. Counted from the read itself: Next alone would count again from the first tap. */
export const PRELOAD_MS = 120_000;
/** A preload that is not whole by then is given up. */
const PRELOAD_WAIT_MS = 20_000;

type Cache = Map<string, PrefetchCacheEntry>;

/** What Home started, and nothing else Next may hold. */
const ours = new Set<PrefetchCacheEntry>();
/** Taken out of the router's memory while nobody can say who is looking. */
let aside: { cache: Cache; entries: [string, PrefetchCacheEntry][] } | null = null;
let running: Promise<void> | null = null;

const routerCache = (): Cache | null => getCurrentAppRouterState()?.prefetchCache ?? null;

function find(cache: Cache, href: string): [string, PrefetchCacheEntry] | null {
  const { pathname, search } = new URL(href, window.location.href);
  for (const [key, entry] of cache) {
    if (entry.kind === 'full' && entry.url.pathname === pathname && entry.url.search === search) return [key, entry];
  }
  return null;
}

const isYoung = (entry: PrefetchCacheEntry) => Date.now() < entry.prefetchTime + PRELOAD_MS;

function remove(entry: PrefetchCacheEntry): void {
  ours.delete(entry);
  const cache = routerCache();
  for (const [key, held] of cache ?? []) if (held === entry) cache?.delete(key);
}

/** Whether a tap on this address would open what was loaded ahead. */
export function isPreloaded(href: string): boolean {
  const cache = routerCache();
  const held = cache && find(cache, href);
  return Boolean(held && isYoung(held[1]));
}

/** Takes every preload out of the router's memory, so that a tap reads the runsheet as without them. */
export function setPreloadsAside(): void {
  const cache = routerCache();
  if (!cache) return;
  const taken = [...cache].filter(([, entry]) => ours.has(entry));
  for (const [key] of taken) cache.delete(key);
  aside = { cache, entries: aside?.cache === cache ? [...aside.entries, ...taken] : taken };
}

/** Puts them back, unless the router has let go of its memory since: an own save or a refresh came between. */
export function giveBackPreloads(): void {
  const cache = routerCache();
  if (aside && aside.cache === cache) {
    for (const [key, entry] of aside.entries) if (ours.has(entry) && isYoung(entry) && !cache.has(key)) cache.set(key, entry);
  }
  aside = null;
}

export function dropPreloads(): void {
  setPreloadsAside();
  aside = null;
  ours.clear();
  running = null;
}

/**
 * Whether the answer came whole and is a runsheet read under this access stamp (what RunsheetArrived gets).
 * False for a read that failed, a refusal, the sign-in page and an answer made for someone else.
 */
async function holdsRunsheet(entry: PrefetchCacheEntry, stamp: string): Promise<boolean> {
  try {
    const seen = new Set<object>();
    const left: unknown[] = [(await entry.data).flightData];
    let found = false;
    while (left.length > 0) {
      const value = left.pop();
      if (typeof value !== 'object' || value === null || seen.has(value)) continue;
      seen.add(value);
      if (typeof (value as PromiseLike<unknown>).then === 'function') {
        // A part still on its way. One that failed rejects.
        left.push(await (value as PromiseLike<unknown>));
        continue;
      }
      const node = value as Record<string, unknown>;
      if (node.$$typeof === Symbol.for('react.lazy')) {
        left.push(node._payload);
        continue;
      }
      const proto = Object.getPrototypeOf(value);
      if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) continue;
      if (node.stamp === stamp) found = true;
      // An element's type is code, not part of the answer.
      for (const key of Object.keys(node)) if (key !== 'type' || !node.$$typeof) left.push(node[key]);
    }
    return found;
  } catch {
    return false;
  }
}

/**
 * Loads one runsheet ahead, after any that is still under way, and resolves once it is whole. One that is not
 * is taken back: Next would keep it for two minutes, and a tap would then load the whole page again or show
 * the old failure. `go` is asked right before it starts.
 */
export async function preload(href: string, prefetch: (href: string) => void, stamp: string, go: () => boolean): Promise<void> {
  while (running) await running;
  const cache = routerCache();
  if (!cache || !go() || isPreloaded(href)) return;
  const old = find(cache, href);
  if (old) cache.delete(old[0]);
  prefetch(href);
  const entry = find(cache, href)?.[1];
  if (!entry) return;
  ours.add(entry);
  setTimeout(() => remove(entry), PRELOAD_MS);

  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), PRELOAD_WAIT_MS);
  });
  const done = Promise.race([holdsRunsheet(entry, stamp), late]).then((whole) => {
    clearTimeout(timer);
    if (!whole) remove(entry);
    if (running === done) running = null;
  });
  running = done;
  await done;
}
