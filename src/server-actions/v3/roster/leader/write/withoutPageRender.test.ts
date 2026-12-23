import { describe, expect, it, jest } from '@jest/globals';
import { AsyncLocalStorage } from 'node:async_hooks';

// Next's stores need the global that its server sets up, before any of them is loaded.
Object.assign(globalThis, { AsyncLocalStorage });
const { workAsyncStorage } = jest.requireActual<any>('next/dist/server/app-render/work-async-storage.external');
const { revalidateTag } = jest.requireActual<typeof import('next/cache')>('next/cache');
const { withoutPageRender } = jest.requireActual<typeof import('./withoutPageRender')>('./withoutPageRender');

/** The parts of Next's per-request store that revalidateTag touches, as an action has them. */
const actionStore = () => ({ route: '/roster', incrementalCache: {}, pathWasRevalidated: false, pendingRevalidatedTags: [] as string[] });

const inAction = <T>(store: ReturnType<typeof actionStore>, run: () => T) =>
  (workAsyncStorage as unknown as { run(s: unknown, fn: () => T): T }).run(store, run);

describe('withoutPageRender, against the real revalidateTag', () => {
  it('would otherwise mark the action answer to carry a page render', async () => {
    const store = actionStore();
    await inAction(store, async () => revalidateTag('rock-attendances'));
    expect(store.pathWasRevalidated).toBe(true);
  });

  it('keeps the purge and drops the render mark', async () => {
    const store = actionStore();
    const result = await inAction(store, () =>
      withoutPageRender(async () => {
        revalidateTag('rock-attendances');
        return 'saved';
      }),
    );
    expect(result).toBe('saved');
    expect(store.pendingRevalidatedTags).toEqual(['rock-attendances']);
    expect(store.pathWasRevalidated).toBe(false);
  });

  it('drops the mark when the save throws, and leaves a mark set before the save alone', async () => {
    const store = actionStore();
    await expect(
      inAction(store, () =>
        withoutPageRender(async () => {
          revalidateTag('a');
          throw new Error('x');
        }),
      ),
    ).rejects.toThrow('x');
    expect(store.pathWasRevalidated).toBe(false);
    store.pathWasRevalidated = true;
    await inAction(store, () => withoutPageRender(async () => undefined));
    expect(store.pathWasRevalidated).toBe(true);
  });
});