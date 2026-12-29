import path from 'path';
import base from '../save-cancel-542/playwright.config';

/**
 * Issue 604: a request the app makes while the page changes is really sent. On the real screens, over the made-up
 * Rock and sign-in of tests/save-cancel-542, in Chromium and WebKit.
 *
 *   pnpm exec playwright test -c tests/dropped-requests-604/playwright.config.ts
 */
const config = {
  ...base,
  testDir: __dirname,
  outputDir: path.resolve(__dirname, '../../.scratch/dropped-requests-604/playwright'),
};

export default config;
