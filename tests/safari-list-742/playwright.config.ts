import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig, devices } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 742: a text that ends with a list opens in Safari's engine, over the fixtures (/dev/v3/S670-tabs).
 *
 *   pnpm exec playwright test -c tests/safari-list-742/playwright.config.ts
 *
 * It starts its own dev server on a free port. SAFARI_LIST_PORT sets the port; SAFARI_LIST_REUSE_SERVER=1 reuses a server on it.
 */
function choosePort(): number {
  const set = process.env.SAFARI_LIST_PORT;
  if (set) {
    if (!/^\d+$/.test(set)) throw new Error('SAFARI_LIST_PORT must be a port number, got "' + set + '"');
    return Number(set);
  }
  const script = "const s=require('net').createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}
const PORT = choosePort();
// Decided once and handed to the workers by env.
process.env.SAFARI_LIST_PORT = String(PORT);
const ROOT = path.resolve(__dirname, '../..');
const DESKTOP = { width: 1440, height: 900 };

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
  outputDir: path.join(ROOT, '.scratch', 'safari-list-742', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}`, actionTimeout: 30_000 },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', viewport: DESKTOP } },
    { name: 'webkit', use: { browserName: 'webkit', viewport: DESKTOP } },
    // 390 wide, with touch and the iPhone's own platform name: Tiptap focuses another way there.
    { name: 'webkit-iphone', use: { ...devices['iPhone 13'] } },
  ],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/S670-tabs`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.SAFARI_LIST_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
