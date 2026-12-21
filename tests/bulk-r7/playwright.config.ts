import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';

/**
 * Bulk edit design acceptance (issue 351, R7): the browser checks the design shipped with, ported to Playwright
 * (checks.spec.ts), and the 31 scenes at three sizes against the design's captures (scenes.spec.ts).
 *
 *   pnpm exec playwright test -c tests/bulk-r7/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on. The gallery (/dev/v3/[render]) renders only when
 * V3_FIXTURE_GALLERY=1 outside production and off Vercel (src/v3/fixtures/gallery/guard.ts), so nothing here runs against a
 * Vercel deployment, and there is no CI job or CI browser gate behind it.
 *
 * It serves on 8000, as `pnpm dev` does. When something else already holds 8000 (another checkout's dev server, say) it takes a
 * free port instead and never talks to that server: the checks must run against this checkout. R7_PORT sets the port, and
 * R7_REUSE_SERVER=1 reuses a server already listening on it (a repeat run while one is up you started yourself).
 */
const PREFERRED_PORT = 8000;

/** The port to serve on: R7_PORT, else 8000 if it is free, else any free port. Decided once, then handed to the workers by env. */
function choosePort(): number {
  if (process.env.R7_PORT) return Number(process.env.R7_PORT);
  const probe =
    "const net=require('net');const free=(p)=>new Promise((r)=>{const s=net.createServer();s.once('error',()=>r(0));s.listen(p,()=>{const a=s.address().port;s.close(()=>r(a));});});" +
    '(async()=>{console.log((await free(' + PREFERRED_PORT + '))||(await free(0)));})();';
  const port = Number(execFileSync(process.execPath, ['-e', probe], { encoding: 'utf8' }).trim());
  process.env.R7_PORT = String(port);
  return port;
}
const PORT = choosePort();
const ROOT = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.spec.ts',
  // One worker: the checks drive one dev server, and each section's results are asserted in order.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  // The first request to each fixture route compiles it.
  timeout: 240_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', 'bulk-r7', 'playwright'),
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    browserName: 'chromium',
    launchOptions: { args: [] },
  },
  webServer: {
    command: PORT === PREFERRED_PORT ? 'pnpm dev' : `rm -rf .next && pnpm exec next dev --turbopack -p ${PORT}`,
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/R7-grid`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.R7_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
