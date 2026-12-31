import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Runsheet 255: section headings in the Timeline and the Template over their fixtures (/dev/v3/S255-*), in
 * Chromium and WebKit. WebKit runs as two projects, `webkit` and `webkit-second`: all of WebKit needs both.
 *
 *   pnpm exec playwright test -c tests/sections-255-timeline/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on, on a free port, so it never talks to another
 * checkout's server. SECTIONS_PORT sets the port; SECTIONS_REUSE_SERVER=1 reuses a server on it. The specs
 * are *.pw.ts, which Jest does not collect.
 */
function choosePort(): number {
  const set = process.env.SECTIONS_PORT;
  if (set) {
    if (!/^\d+$/.test(set)) throw new Error(`SECTIONS_PORT must be a port number, got "${set}"`);
    return Number(set);
  }
  const script = "const s=require('net').createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}
const PORT = choosePort();
// Decided once and handed to the workers by env.
process.env.SECTIONS_PORT = String(PORT);
const ROOT = path.resolve(__dirname, '../..');
/**
 * The titles of WebKit's first part: the "at 360", "at 390" and "at 820" groups. The second part is every other
 * test ("at 1440", the tests without a width and the picture tests). Both select by this one expression, so each
 * test is in exactly one part.
 */
const WEBKIT_FIRST = / at (360|390|820) /;

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.pw.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  // The first request to each fixture route compiles it.
  timeout: 240_000,
  expect: { timeout: 60_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', 'sections-255-timeline', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    // A page load in WebKit hangs in the long list in one browser and never alone (seen at "at 1440 >
    // S255-lighting does not scroll sideways"). A project of its own gets a fresh worker and browser. The cause is
    // NOT proven: this split avoids the hang, it does not fix it.
    { name: 'webkit', use: { browserName: 'webkit' }, grep: WEBKIT_FIRST },
    { name: 'webkit-second', use: { browserName: 'webkit' }, grepInvert: WEBKIT_FIRST },
  ],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/primitives`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.SECTIONS_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
