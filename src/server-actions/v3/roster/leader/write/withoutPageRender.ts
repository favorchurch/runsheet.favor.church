import 'server-only';

import { workAsyncStorage } from 'next/dist/server/app-render/work-async-storage.external';

/**
 * Runs a save without letting it put a page render into the server action's answer.
 *
 * Every Rock write purges the Data Cache with revalidateTag (rockFetch), and Next renders the
 * current page into the answer of any action that revalidated something. The purge stays: the
 * tags are still applied when the action ends. Only Next's "render the page too" mark is put
 * back, so the roster on screen is never re-read by a save. The leader views update the cells a
 * save changed themselves, and the client refreshes the app's page cache once it is off the grid.
 *
 * This leans on a Next internal (`workStore.pathWasRevalidated`); withoutPageRender.test.ts
 * runs the real revalidateTag against it, so a Next upgrade that moves it fails there.
 */
export async function withoutPageRender<T>(run: () => Promise<T>): Promise<T> {
  const store = workAsyncStorage.getStore();
  const before = store?.pathWasRevalidated;
  try {
    return await run();
  } finally {
    if (store) store.pathWasRevalidated = before;
  }
}
