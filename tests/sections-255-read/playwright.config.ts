import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Runsheet 255: Classic and the PDF over their fixtures (/dev/v3/S255-*), in Chromium and WebKit.
 *
 *   pnpm exec playwright test -c tests/sections-255-read/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on, on a free port, so it never talks to another
 * checkout's server. SECTIONS_PORT sets the port; SECTIONS_REUSE_SERVER=1 reuses a server on it. The PDF
 * fixtures need Ghostscript (`gs`) to draw their pages. The specs are *.pw.ts, which Jest does not collect.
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
/** The eight PDF tests of read.pw.ts. A picture of a PDF screen ("picture S255-pdf 390") does not match. */
const PDF_TESTS = /S255-pdf(-plain)? at \d+ draws every export's pages$/;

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
  outputDir: path.join(ROOT, '.scratch', 'sections-255-read', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' }, grepInvert: PDF_TESTS },
    // A project of its own gets a fresh worker and browser. WebKit in a long-used browser sometimes never sends
    // the page request after a page with large pictures inside; a fresh browser avoids it. The cause is not proven.
    { name: 'webkit-pdf', use: { browserName: 'webkit' }, grep: PDF_TESTS },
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
