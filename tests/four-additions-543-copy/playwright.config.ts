import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 543 A (Copy rows from another service) over its fixtures (/dev/v3/F543-a*), in Chromium and WebKit.
 *
 *   pnpm exec playwright test -c tests/four-additions-543-copy/playwright.config.ts --project=chromium --project=webkit
 *
 * Starts its own dev server with the fixture gallery enabled on a free port unless COPY_PORT is set.
 * COPY_REUSE_SERVER=1 reuses an existing server on that port. Specs are *.pw.ts so Jest ignores them.
 * The picture test writes to .scratch/four-additions-543-copy/shots/ (ignored by git). Set COPY_SAVE_SHOTS=1 to
 * retake the committed pictures in docs/v3/543-four-additions-build/copy/.
 */
function choosePort(): number {
  const set = process.env.COPY_PORT;
  if (set) {
    if (!/^\d+$/.test(set)) throw new Error(`COPY_PORT must be a port number, got "${set}"`);
    return Number(set);
  }
  const script = "const s=require('net').createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}

const PORT = choosePort();
process.env.COPY_PORT = String(PORT);
const ROOT = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.pw.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  timeout: 240_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', 'four-additions-543-copy', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}`, actionTimeout: 20_000 },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/F543-a`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.COPY_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
