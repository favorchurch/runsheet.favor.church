import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 251, add-song: the Add song line in the Table, on the fixture route /dev/v3/S251-table and the view-only route,
 * in Chromium and WebKit. The spec measures element boxes, computed styles and real key presses.
 *
 *   pnpm exec playwright test -c tests/song-key-251/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on, on a free port, unless SONG_KEY_PORT gives one. The server it
 * starts is its own, never 8000. SONG_KEY_REUSE_SERVER=1 reuses a server already listening on SONG_KEY_PORT.
 */
function choosePort(): number {
  const set = process.env.SONG_KEY_PORT;
  if (set !== undefined) {
    if (!/^\d+$/.test(set) || Number(set) < 1 || Number(set) > 65535) throw new Error('SONG_KEY_PORT must be a port number, got "' + set + '"');
    return Number(set);
  }
  const script = "const net=require('net');const s=net.createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}
const PORT = choosePort();
const ROOT = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.spec.ts',
  // One worker: one dev server, and the sizes and selections of a test are measured in order.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  // The first request to each fixture route compiles it.
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', 'song-key-251', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/S251-table`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.SONG_KEY_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
