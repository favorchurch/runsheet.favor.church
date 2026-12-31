import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 670: the services of a day as tabs, over the fixtures (/dev/v3/S670-tabs), in Chromium and WebKit.
 *
 *   pnpm exec playwright test -c tests/service-tabs-670/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on, on a free port, so it never talks to another
 * checkout's server. TABS_PORT sets the port; TABS_REUSE_SERVER=1 reuses a server on it. The specs are
 * *.pw.ts, which Jest does not collect.
 */
function choosePort(): number {
  const set = process.env.TABS_PORT;
  if (set) {
    if (!/^\d+$/.test(set)) throw new Error('TABS_PORT must be a port number, got "' + set + '"');
    return Number(set);
  }
  const script = "const s=require('net').createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}
const PORT = choosePort();
// Decided once and handed to the workers by env.
process.env.TABS_PORT = String(PORT);
const ROOT = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.pw.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  // The first request to each fixture route compiles it.
  timeout: 120_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', 'service-tabs-670', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}`, actionTimeout: 30_000 },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/S670-tabs`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.TABS_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
