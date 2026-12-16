/**
 * In-memory stand-in for the Next.js data cache (`unstable_cache`, `revalidateTag`, `revalidatePath`),
 * which has no request store under Jest. Entries are keyed by key parts plus arguments, stored as JSON
 * as the real cache does, and dropped by tag. Calls are recorded so tests can assert on them.
 */
export const fakeDataCache = {
  entries: new Map<string, { json: string; tags: string[] }>(),
  options: [] as Array<{ tags?: string[]; revalidate?: number | false }>,
  invalidatedTags: [] as string[],
  invalidatedPaths: [] as string[],
  fills: 0,

  reset() {
    this.entries.clear();
    this.options.length = 0;
    this.invalidatedTags.length = 0;
    this.invalidatedPaths.length = 0;
    this.fills = 0;
  },

  /** Everything the cache holds, as text, to prove what never reaches it. */
  contents(): string {
    return [...this.entries.values()].map((entry) => entry.json).join('\n');
  },
};

export const nextCacheMock = {
  unstable_cache: (fn: (...args: any[]) => Promise<unknown>, keyParts?: string[], options?: { tags?: string[]; revalidate?: number | false }) => {
    fakeDataCache.options.push({ tags: options?.tags, revalidate: options?.revalidate });
    return async (...args: unknown[]) => {
      const key = JSON.stringify([keyParts ?? [], args]);
      const hit = fakeDataCache.entries.get(key);
      if (hit) return JSON.parse(hit.json);
      const value = await fn(...args);
      fakeDataCache.fills += 1;
      fakeDataCache.entries.set(key, { json: JSON.stringify(value), tags: options?.tags ?? [] });
      return JSON.parse(JSON.stringify(value));
    };
  },
  revalidateTag: (tag: string) => {
    fakeDataCache.invalidatedTags.push(tag);
    for (const [key, entry] of fakeDataCache.entries) if (entry.tags.includes(tag)) fakeDataCache.entries.delete(key);
  },
  revalidatePath: (path: string) => {
    fakeDataCache.invalidatedPaths.push(path);
  },
};
