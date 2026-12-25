import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { choosePort as choose, devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 521: the one-time welcome over its fixtures (/dev/v3/W521-*), in Chromium and WebKit.
 *
 *   pnpm exec playwright test -c tests/welcome-521/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on, on 8000 or a free port when something else holds 8000, so it
 * never talks to another checkout's server. WELCOME_PORT sets the port; WELCOME_REUSE_SERVER=1 reuses a server on it.
 * Jest does not collect this folder (jest.config.ts).
 */
function choosePort(): number {
  const set = process.env.WELCOME_PORT;
  // Checked here so the error names the variable this config reads, not the shared helper's.
  if (set && (!/^\d+$/.test(set) || Number(set) < 1 || Number(set) > 65535)) throw new Error('WELCOME_PORT must be a port number from 1 to 65535, got "' + set + '"');
  const probe = (preferred: number) => {
    const script =
      "const net=require('net');const free=(p)=>new Promise((r)=>{const s=net.createServer();s.once('error',()=>r(0));s.listen(p,()=>{const a=s.address().port;s.close(()=>r(a));});});" +
      '(async()=>{console.log((await free(' + preferred + '))||(await free(0)));})();';
    return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
  };
  const port = choose({ R7_PORT: process.env.WELCOME_PORT, R7_REUSE_SERVER: process.env.WELCOME_REUSE_SERVER }, probe);
  // Decided once and handed to the workers by env.
  process.env.WELCOME_PORT = String(port);
  return port;
}
const PORT = choosePort();
const ROOT = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.spec.ts',
  // One at a time: the welcome counts seconds from the arrival, and a busy dev server would spend them.
  workers: 1,
  retries: 0,
  forbidOnly: true,
  // The first request to each fixture route compiles it. Kept short so a wrong wait cannot eat the slot.
  timeout: 60_000,
  // Every wait has a short limit of its own, so a wait on something that never shows fails in seconds.
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', 'welcome-521', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}`, actionTimeout: 10_000, navigationTimeout: 10_000 },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' }, grepInvert: /@scrollbar/ },
    { name: 'webkit', use: { browserName: 'webkit' }, grepInvert: /@scrollbar/ },
    // Scrollbars shown: the only project that can drag one.
    { name: 'chromium-scrollbar', use: { browserName: 'chromium', launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } }, grep: /@scrollbar/ },
  ],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/W521-home`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.WELCOME_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    // The server's first load of a route. On a slower machine, start it yourself with V3_FIXTURE_GALLERY=1 and set WELCOME_REUSE_SERVER=1.
    timeout: 30_000,
  },
});
