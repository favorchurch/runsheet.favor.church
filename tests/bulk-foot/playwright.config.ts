import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 502: the Bulk edit bar and the frame under it at 900 and up (src/v3/bulk/bulk.css). The spec measures element boxes
 * on the fixture routes /dev/v3/R301-table-key-roles-open and /dev/v3/R301-view-only-person-table.
 *
 *   pnpm exec playwright test -c tests/bulk-foot/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on, on a free port of its own. It never uses 8000, the port of
 * `pnpm dev`, so it never talks to another checkout's server. BULK_FOOT_PORT sets the port (not 8000);
 * BULK_FOOT_REUSE_SERVER=1 reuses a server already listening on that port. Jest does not collect this folder (jest.config.ts).
 */
const NORMAL_PORT = 8000;

/** The port to serve on: BULK_FOOT_PORT when set, else a free port the operating system picks. */
function choosePort(): number {
  const set = process.env.BULK_FOOT_PORT;
  if (set !== undefined) {
    if (!/^\d+$/.test(set) || Number(set) < 1 || Number(set) > 65535) {
      throw new Error('BULK_FOOT_PORT must be a port number from 1 to 65535, got "' + set + '"');
    }
    if (Number(set) === NORMAL_PORT) throw new Error('BULK_FOOT_PORT must not be ' + NORMAL_PORT + ' (the port of pnpm dev)');
    return Number(set);
  }
  if (process.env.BULK_FOOT_REUSE_SERVER === '1') {
    throw new Error('BULK_FOOT_REUSE_SERVER=1 needs BULK_FOOT_PORT: the server to reuse is on that port');
  }
  const script =
    "const net=require('net');const s=net.createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
}
const PORT = choosePort();
process.env.BULK_FOOT_PORT = String(PORT);
const ROOT = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.spec.ts',
  // One worker: one dev server, and the sizes and scroll positions of a test are measured in order.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  // The first request to each fixture route compiles it.
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', 'bulk-foot', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/R301-table-key-roles-open`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.BULK_FOOT_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
