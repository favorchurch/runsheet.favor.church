import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 542: drafts on a real device copy (/dev/v3/S542-device), in Chromium and WebKit: reload, sign out, a
 * second tab, offline and the older version's kept changes.
 *
 *   pnpm exec playwright test -c tests/save-cancel-542-device/playwright.config.ts
 *
 * It starts its own dev server with the fixture gallery on and a stand-in identity provider, both on free ports.
 * The specs are *.pw.ts, which Jest does not collect.
 */
function freePort(name: string): number {
  const set = process.env[name];
  if (set) return Number(set);
  const script = "const s=require('net').createServer();s.listen(0,()=>{console.log(s.address().port);s.close();});";
  const port = Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim());
  // Decided once and handed to the workers by env.
  process.env[name] = String(port);
  return port;
}
const PORT = freePort('SAVE_DEVICE_PORT');
const ISSUER = freePort('SAVE_DEVICE_ISSUER_PORT');
const ROOT = path.resolve(__dirname, '../..');
// The app compares a request's origin with AUTH0_BASE_URL, and Next names a local request localhost.
const BASE = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: __dirname,
  testMatch: '*.pw.ts',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  // The first request to each route compiles it.
  timeout: 180_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  outputDir: path.join(ROOT, '.scratch', 'save-cancel-542-device', 'playwright'),
  use: { baseURL: BASE, actionTimeout: 20_000, timezoneId: 'Asia/Manila', viewport: { width: 1280, height: 800 } },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: [
    {
      command: `node tests/save-cancel-542-device/issuer.js ${ISSUER}`,
      cwd: ROOT,
      url: `http://127.0.0.1:${ISSUER}/.well-known/openid-configuration`,
    },
    {
      command: devServerCommand(PORT),
      cwd: ROOT,
      url: `${BASE}/dev/v3/S542-device`,
      // Made-up values: the sign-out route runs, and nobody can sign in.
      env: {
        V3_FIXTURE_GALLERY: '1',
        NODE_ENV: 'development',
        AUTH0_SECRET: 'made-up-secret-for-the-device-checks-only',
        AUTH0_BASE_URL: BASE,
        AUTH0_ISSUER_BASE_URL: `http://127.0.0.1:${ISSUER}`,
        AUTH0_CLIENT_ID: 'made-up',
        AUTH0_CLIENT_SECRET: 'made-up',
      },
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      timeout: 240_000,
    },
  ],
});
