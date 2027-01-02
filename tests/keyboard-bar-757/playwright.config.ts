import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Runsheet 757: only the cell bar shows while a phone's keyboard is open. Over the made-up fixtures /dev/v3/K757-*,
 * with touch, in hidden Chromium and WebKit. The keyboard is emulated: see keyboard.pw.ts.
 *
 *   pnpm exec playwright test -c tests/keyboard-bar-757/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on, on a free port, and stops it. KB_PORT sets the port;
 * KB_REUSE_SERVER=1 reuses a server on it. The specs are *.pw.ts, which Jest does not collect.
 */
function choosePort(): number {
  const set = process.env.KB_PORT;
  if (set) {
    if (!/^\d+$/.test(set)) throw new Error('KB_PORT must be a port number, got "' + set + '"');
    return Number(set);
  }
  const script = "const s=require('net').createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}
const PORT = choosePort();
// Decided once and handed to the workers by env.
process.env.KB_PORT = String(PORT);
const ROOT = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.pw.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  // The first request to each fixture route compiles it.
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', '757', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}`, actionTimeout: 20_000, timezoneId: 'Asia/Manila' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/K757-table`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.KB_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
