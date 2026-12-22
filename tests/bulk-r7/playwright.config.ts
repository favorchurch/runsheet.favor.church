import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { choosePort as choose, devServerCommand } from '../../scripts/v3-visual/r7Server';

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
 * R7_REUSE_SERVER=1 reuses a server already listening on it (8000 unless R7_PORT says otherwise).
 */
/** The port to serve on, decided once and handed to the workers by env. */
function choosePort(): number {
  const probe = (preferred: number) => {
    const script =
      "const net=require('net');const free=(p)=>new Promise((r)=>{const s=net.createServer();s.once('error',()=>r(0));s.listen(p,()=>{const a=s.address().port;s.close(()=>r(a));});});" +
      '(async()=>{console.log((await free(' + preferred + '))||(await free(0)));})();';
    return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
  };
  const port = choose(process.env, probe);
  process.env.R7_PORT = String(port);
  return port;
}
const PORT = choosePort();
const ROOT = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: __dirname,
  globalSetup: require.resolve('./globalSetup'),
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
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/R7-grid`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.R7_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
