import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { choosePort as choose, devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 308: the apply line and sheet over their fixtures (/dev/v3/A308-*), in Chromium and WebKit.
 *
 *   pnpm exec playwright test -c tests/apply-308/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on, on 8000 or a free port when something else holds 8000, so it
 * never talks to another checkout's server. APPLY_PORT sets the port; APPLY_REUSE_SERVER=1 reuses a server on it.
 * Jest does not collect this folder (jest.config.ts).
 */
function choosePort(): number {
  const set = process.env.APPLY_PORT;
  // Checked here so the error names the variable this config reads, not the shared helper's.
  if (set && !/^\d+$/.test(set)) throw new Error('APPLY_PORT must be a port number, got "' + set + '"');
  const probe = (preferred: number) => {
    const script =
      "const net=require('net');const free=(p)=>new Promise((r)=>{const s=net.createServer();s.once('error',()=>r(0));s.listen(p,()=>{const a=s.address().port;s.close(()=>r(a));});});" +
      '(async()=>{console.log((await free(' + preferred + '))||(await free(0)));})();';
    return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
  };
  const port = choose({ R7_PORT: process.env.APPLY_PORT, R7_REUSE_SERVER: process.env.APPLY_REUSE_SERVER }, probe);
  // Decided once and handed to the workers by env.
  process.env.APPLY_PORT = String(port);
  return port;
}
const PORT = choosePort();
const ROOT = path.resolve(__dirname, '../..');

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.spec.ts',
  workers: 2,
  fullyParallel: true,
  retries: 0,
  forbidOnly: true,
  // The first request to each fixture route compiles it.
  timeout: 180_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', 'apply-308', 'playwright'),
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command: devServerCommand(PORT),
    cwd: ROOT,
    url: `http://127.0.0.1:${PORT}/dev/v3/A308-timeline`,
    env: { V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
    reuseExistingServer: process.env.APPLY_REUSE_SERVER === '1',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 240_000,
  },
});
