import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 669, part 1: Songs in the navigation and the library, over the fixtures (/dev/v3/S669-*), in
 * Chromium and WebKit. WebKit runs as three projects, `webkit`, `webkit-library-widths` and
 * `webkit-song-widths`: all of WebKit needs all three.
 *
 *   pnpm exec playwright test -c tests/songs-669/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on, on a free port, so it never talks to another
 * checkout's server. SONGS_PORT sets the port; SONGS_REUSE_SERVER=1 reuses a server on it. The specs are
 * *.pw.ts, which Jest does not collect. pictures.pw.ts runs only when SONGS_STAMPED names the folder of
 * stamped pictures (gold-stamp/evidence on branch design/669-song-manager).
 */
function choosePort(): number {
  const set = process.env.SONGS_PORT;
  if (set) {
    if (!/^\d+$/.test(set)) throw new Error('SONGS_PORT must be a port number, got "' + set + '"');
    return Number(set);
  }
  const script = "const s=require('net').createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}
const PORT = choosePort();
// Decided once and handed to the workers by env.
process.env.SONGS_PORT = String(PORT);
const ROOT = path.resolve(__dirname, '../..');
/** The two tests that open every scene at four widths, about 60 page loads each. */
const LIBRARY_WIDTHS = /nothing scrolls sideways at/;
const SONG_WIDTHS = /no song scene or song sheet scrolls sideways at/;

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.pw.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  // The first request to each fixture route compiles it.
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', 'songs-669', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}`, actionTimeout: 30_000, timezoneId: 'Asia/Manila' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    // A page load in WebKit hangs in a long list in one browser and never alone (seen twice after about 75
    // loads, at "from 600 to 1179"). A project of its own gets a fresh worker and browser. The cause is NOT
    // proven: this split avoids the hang, it does not fix it (as in tests/sections-255-timeline).
    { name: 'webkit', use: { browserName: 'webkit' }, grepInvert: [LIBRARY_WIDTHS, SONG_WIDTHS] },
    { name: 'webkit-library-widths', use: { browserName: 'webkit' }, grep: LIBRARY_WIDTHS },
    { name: 'webkit-song-widths', use: { browserName: 'webkit' }, grep: SONG_WIDTHS },
  ],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/S669-library-reader`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.SONGS_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
