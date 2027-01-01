import { test as base } from 'playwright/test';

/**
 * Each WebKit test gets a browser of its own. In a WebKit that has served other tests, the first page load of a
 * new session sometimes never starts: a trace shows no request sent at all, so no page code had run (issue 535,
 * point 5, has the same on older screens). The cause is NOT proven: this avoids the hang, it does not fix it.
 */
export const test = base.extend({
  context: async ({ browser, browserName, playwright }, run) => {
    const own = browserName === 'webkit' ? await playwright.webkit.launch() : null;
    try {
      const context = await (own ?? browser).newContext();
      try {
        await run(context);
      } finally {
        await context.close();
      }
    } finally {
      // Also when the test failed: a browser left behind slows every test after it.
      await own?.close();
    }
  },
});
