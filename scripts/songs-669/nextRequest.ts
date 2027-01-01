/**
 * Next's data cache with one request around the work, for code that runs outside a Next server: the
 * measurement (measure.ts) and the read-count tests of the shared song list. unstable_cache, revalidateTag,
 * revalidatePath and the choice of which tags a read carries are Next's own. Only the store behind them is
 * here, in memory, and it drops an entry by the time of the last purge of one of its tags, as the host does.
 *
 * Import it before anything that loads Next's cache: Next makes its request stores when it is loaded.
 */
/* eslint-disable @typescript-eslint/no-var-requires -- Next's modules load after the line that follows */
import { AsyncLocalStorage } from 'node:async_hooks';

Object.assign(globalThis, { AsyncLocalStorage });

const { IncrementalCache } = require('next/dist/server/lib/incremental-cache');
const { getImplicitTags } = require('next/dist/server/lib/implicit-tags');
const { workAsyncStorage } = require('next/dist/server/app-render/work-async-storage.external');
const { workUnitAsyncStorage } = require('next/dist/server/app-render/work-unit-async-storage.external');

/** Next's own limit for one entry. */
const ENTRY_LIMIT = 2 * 1024 * 1024;

interface Stored {
  value: unknown;
  lastModified: number;
  /** Order of writes and purges, which the clock cannot give within one millisecond. */
  at: number;
}

export function dataCache() {
  const entries = new Map<string, Stored>();
  const purged = new Map<string, number>();
  let order = 0;
  const cache = {
    entries,
    /** Makes every read and store fail, as a cache that is down does. */
    broken: false,
    /** What is held under these key parts, as JSON text lengths. */
    sizes: () => [...entries.values()].map((entry) => JSON.stringify(entry.value).length),
    Handler: class {
      async get(key: string, ctx: { tags?: string[]; softTags?: string[] }) {
        if (cache.broken) throw new Error('the cache is down');
        const entry = entries.get(key);
        if (!entry) return null;
        const dropped = [...(ctx.tags ?? []), ...(ctx.softTags ?? [])].some((tag) => (purged.get(tag) ?? 0) > entry.at);
        return dropped ? null : { value: entry.value, lastModified: entry.lastModified };
      }
      async set(key: string, value: unknown) {
        if (cache.broken) throw new Error('the cache is down');
        order += 1;
        if (value && JSON.stringify(value).length <= ENTRY_LIMIT) entries.set(key, { value, lastModified: Date.now(), at: order });
      }
      async revalidateTag(tags: string | string[]) {
        order += 1;
        for (const tag of [tags].flat()) purged.set(tag, order);
      }
      resetRequestCache() {}
    },
  };
  return cache;
}

export type DataCache = ReturnType<typeof dataCache>;

/**
 * Runs `work` as a server action sent from `pathname`, then does what Next does when an action ends: it
 * stores what was read and applies what was purged.
 */
export async function inRequest<T>(cache: DataCache, work: () => Promise<T>, pathname = '/songs'): Promise<T> {
  const incrementalCache = new IncrementalCache({
    dev: false,
    minimalMode: false,
    requestHeaders: {},
    getPrerenderManifest: () => ({ version: 4, routes: {}, dynamicRoutes: {}, notFoundRoutes: [], preview: { previewModeId: 'none' } }),
    CurCacheHandler: cache.Handler,
    fetchCacheKeyPrefix: '',
    allowedRevalidateHeaderKeys: [],
  });
  const workStore = {
    route: pathname,
    page: `${pathname}/page`,
    incrementalCache,
    pendingRevalidatedTags: [] as string[],
    pendingRevalidates: {} as Record<string, Promise<unknown>>,
    pathWasRevalidated: false,
    nextFetchId: 1,
  };
  const requestStore = {
    type: 'request',
    phase: 'action',
    implicitTags: await getImplicitTags(`${pathname}/page`, { pathname }, null),
    url: { pathname, search: '' },
  };
  try {
    return await workAsyncStorage.run(workStore, () => workUnitAsyncStorage.run(requestStore, work));
  } finally {
    // A store that fails is Next's to log, not the answer's.
    await Promise.allSettled(Object.values(workStore.pendingRevalidates));
    await incrementalCache.revalidateTag(workStore.pendingRevalidatedTags);
  }
}
