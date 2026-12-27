import { execFileSync } from 'child_process';
import path from 'path';
import { defineConfig } from 'playwright/test';
import { devServerCommand } from '../../scripts/v3-visual/r7Server';

/**
 * Issue 542 on the real screens: /services/[channelId] and /runsheet, signed in as a made-up person, over a Rock
 * and a version store that the tests themselves serve (fakeRock.ts). In Chromium and WebKit.
 *
 *   pnpm exec playwright test -c tests/save-cancel-542/playwright.config.ts
 *
 * It starts its own dev server and a stand-in identity provider on free ports. Every address the app could reach
 * is set here to a local one or to nothing, so that no value from an env file is used. The specs are *.pw.ts,
 * which Jest does not collect.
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
const PORT = freePort('SAVE_REAL_PORT');
const ROCK = freePort('SAVE_REAL_ROCK_PORT');
const ISSUER = freePort('SAVE_REAL_ISSUER_PORT');
const ROOT = path.resolve(__dirname, '../..');
// The app compares a request's origin with AUTH0_BASE_URL, and Next names a local request localhost.
const BASE = `http://localhost:${PORT}`;
const SECRET = 'made-up-secret-for-the-real-screen-checks-only';
process.env.SAVE_REAL_SECRET = SECRET;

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
  outputDir: path.join(ROOT, '.scratch', 'save-cancel-542', 'playwright'),
  use: { baseURL: BASE, actionTimeout: 20_000, timezoneId: 'Asia/Manila', viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' },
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
      // A gallery page: it asks Rock nothing, which is not up until the first test.
      url: `${BASE}/dev/v3/R6-G01`,
      env: {
        V3_FIXTURE_GALLERY: '1',
        NODE_ENV: 'development',
        AUTH0_SECRET: SECRET,
        AUTH0_BASE_URL: BASE,
        NEXT_PUBLIC_AUTH0_BASE_URL: BASE,
        NEXT_PUBLIC_APP_URL: BASE,
        AUTH0_ISSUER_BASE_URL: `http://127.0.0.1:${ISSUER}`,
        AUTH0_CLIENT_ID: 'made-up',
        AUTH0_CLIENT_SECRET: 'made-up',
        ROCK_API_URL: `http://127.0.0.1:${ROCK}/api`,
        NEXT_PUBLIC_ROCK_API_URL: `http://127.0.0.1:${ROCK}/api`,
        ROCK_API_KEY: 'made-up',
        ROCK_FETCH_REVALIDATE_SECONDS: '0',
        ROCK_CACHE_TTL_SECONDS: '0',
        ROCK_CACHE_VERSION_TTL_SECONDS: '0',
        REDIS_URL: '',
        RUNSHEET_V3_STORE_URL: `http://127.0.0.1:${ROCK}/store`,
        RUNSHEET_V3_STORE_SERVICE_ROLE_KEY: 'made-up',
        RUNSHEET_V3_STORE_TABLE_PREFIX: 'test_v3_',
        SUPABASE_URL: '',
        SUPABASE_SERVICE_ROLE_KEY: '',
        BLOB_READ_WRITE_TOKEN: '',
        BLOB_URL_PREFIX: '',
        YOUTUBE_API_KEY: '',
        // Set as empty, so that an env file cannot turn the fixture gallery off or change a real screen.
        VERCEL: '',
        VERCEL_ENV: '',
        RSVP_LINK_ENABLED: '',
      },
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      timeout: 240_000,
    },
  ],
});
