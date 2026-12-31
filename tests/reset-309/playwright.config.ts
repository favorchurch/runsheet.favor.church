import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 309 ("Reset to template") over /dev/v3/R309-reset*, in Chromium and WebKit.
 *
 *   pnpm exec playwright test -c tests/reset-309/playwright.config.ts
 *
 * Starts its own dev server on a free port unless RESET_PORT is set. The pictures scenes write to RESET_SHOTS, or .scratch/reset-309/shots/.
 */
function choosePort(): number {
  const set = process.env.RESET_PORT;
  if (set) {
    if (!/^\d+$/.test(set)) throw new Error(`RESET_PORT must be a port number, got "${set}"`);
    return Number(set);
  }
  const script = "const s=require('net').createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}

const PORT = choosePort();
process.env.RESET_PORT = String(PORT);
const ROOT = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.pw.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', 'reset-309', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}`, actionTimeout: 20_000 },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/R309-reset`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.RESET_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
