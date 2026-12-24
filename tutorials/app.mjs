// What the shared tutorial tools (rico-mode skills/app-tutorials) need to know about Runsheet.
// Screens come from the local fixture gallery (/dev/v3/<render>): made-up people, no sign-in, no Rock.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

const root = new URL('..', import.meta.url).pathname;
const file = path => new URL('../public/' + path, import.meta.url).pathname;

const freePort = () => new Promise((done, fail) => {
  const server = createServer();
  server.once('error', fail);
  server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => done(port)); });
});

/** True once the gallery answers. The first compile takes about a minute on a busy Mac. */
async function ready(baseUrl, stopped) {
  for (let i = 0; i < 120 && !stopped(); i++) {
    const ok = await fetch(baseUrl + '/dev/v3/primitives', { signal: AbortSignal.timeout(120_000) }).then(r => r.ok, () => false);
    if (ok) return;
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error('The fixture gallery did not start.');
}

/** Starts the gallery on a free port. TUTORIAL_BASE_URL uses one that is already running in this checkout. */
async function start() {
  const reset = async () => {};   // fixtures keep nothing between page loads
  if (process.env.TUTORIAL_BASE_URL) {
    await ready(process.env.TUTORIAL_BASE_URL, () => false);
    return { baseUrl: process.env.TUTORIAL_BASE_URL, reset, stop: async () => {} };
  }
  const port = await freePort();
  const server = spawn('pnpm', ['exec', 'next', 'dev', '--turbopack', '-p', String(port)], {
    cwd: root, detached: true, stdio: 'ignore',
    env: { ...process.env, V3_FIXTURE_GALLERY: '1', NODE_ENV: 'development' },
  });
  let exited = false;
  server.once('exit', () => { exited = true; });
  const stop = async () => { if (!exited) try { process.kill(-server.pid, 'SIGTERM'); } catch { /* already gone */ } };
  process.once('exit', () => { void stop(); });
  const baseUrl = `http://127.0.0.1:${port}`;
  try { await ready(baseUrl, () => exited); } catch (error) { await stop(); throw error; }
  return { baseUrl, reset, stop };
}

export default {
  name: 'Runsheet',
  slug: 'runsheet',
  timezone: 'Asia/Manila',
  clock: '2026-12-13T09:46:00+08:00',   // the fixtures' Sunday, during the 9AM service
  start,

  /** Runs in the page before every picture: hides what the live app does not show (the dev badge, and the Roster count only fixtures pass). */
  tidy: () => {
    if (document.getElementById('tutorial-tidy')) return;
    const style = document.createElement('style');
    style.id = 'tutorial-tidy';
    style.textContent = 'nextjs-portal, .v3-count { display: none !important; }';
    document.head.append(style);
  },

  /** Named things a step can do that are not a click. */
  run: {
    showNeedsResponse: page => page.locator('select.v3-filter-select').selectOption('needs-response'),
  },

  look: {
    // The Green look's own colours (src/v3/styles/tokens.css).
    canvas: '#e8eee5', ink: '#121411', surface: '#ffffff', muted: '#485347', accent: '#f45500', accentText: '#a53400', rail: '#18291f', railText: '#a7b9a8',
    mark: file('v3/logo/runsheet-icon.svg'),
    display: { regular: file('fonts/favor/Favorvetica-Bold.otf'), bold: file('fonts/favor/Favorvetica-Bold.otf') },
  },
};
