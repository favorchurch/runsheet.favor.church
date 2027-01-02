import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 766: Songs moves from the navigation into the Account window. A picture run over the fixtures (/dev/v3/N267-*,
 * /dev/v3/SM766-*, /dev/v3/S669-library-reader) at 390 by 844 and 1440 by 900, in Chromium.
 *
 *   pnpm exec playwright test -c tests/songs-menu-766/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on, on a free port, so it never talks to another
 * checkout's server. SONGS_MENU_PORT sets the port; SONGS_MENU_REUSE_SERVER=1 reuses a server on it.
 * SONGS_MENU_OUT names the folder for the pictures (default .scratch/376d986d/after). The specs are *.pw.ts,
 * which Jest does not collect.
 */
function choosePort(): number {
  const set = process.env.SONGS_MENU_PORT;
  if (set) {
    if (!/^\d+$/.test(set)) throw new Error('SONGS_MENU_PORT must be a port number, got "' + set + '"');
    return Number(set);
  }
  const script = "const s=require('net').createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}
const PORT = choosePort();
// Decided once and handed to the workers by env.
process.env.SONGS_MENU_PORT = String(PORT);
const ROOT = path.resolve(__dirname, '../..');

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
  outputDir: path.join(ROOT, '.scratch', '376d986d', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}`, actionTimeout: 30_000, timezoneId: 'Asia/Manila' },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/SM766-account`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.SONGS_MENU_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
