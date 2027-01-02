import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 671: a block of cells in the Table, selected and copied, over the fixtures (/dev/v3/S671-table and the
 * view-only /dev/v3/S670-viewer), in Chromium and WebKit.
 *
 *   pnpm exec playwright test -c tests/table-select-671/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on, on a free port, so it never talks to another
 * checkout's server. BLOCK_PORT sets the port; BLOCK_REUSE_SERVER=1 reuses a server on it. The specs are
 * *.pw.ts, which Jest does not collect.
 */
function choosePort(): number {
  const set = process.env.BLOCK_PORT;
  if (set) {
    if (!/^\d+$/.test(set)) throw new Error('BLOCK_PORT must be a port number, got "' + set + '"');
    return Number(set);
  }
  const script = "const s=require('net').createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}
const PORT = choosePort();
// Decided once and handed to the workers by env.
process.env.BLOCK_PORT = String(PORT);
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
  outputDir: path.join(ROOT, '.scratch', 'table-select-671', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}`, actionTimeout: 30_000 },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/S671-table`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.BLOCK_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
