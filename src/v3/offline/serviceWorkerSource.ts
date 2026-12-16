/**
 * The Runsheet service worker, served at /v3-sw.js by src/app/v3-sw.js/route.ts. It is a template so
 * every release names its caches differently: a new release installs next to the old one. The old
 * release's caches (and the shell and assets in them) are deleted once the new shell is fully stored
 * (at activate, or at the later successful cacheShell), never before, so a device always has an offline page.
 */
const SERVICE_WORKER_TEMPLATE = String.raw`/*
 * Runsheet Studio service worker (SPEC "Offline and reconciliation").
 *
 * Caches only the app shell (the /offline page) and static assets. API routes, server actions,
 * React Server Component payloads and page HTML from the server are never cached: navigations go
 * to the network, and only when the network fails is the cached shell shown, which reads the last
 * confirmed plans from IndexedDB on the device. Signing out deletes the caches and that database.
 */
const VERSION = '__RELEASE__';
const PREFIX = 'runsheet-v3-';
const SHELL_CACHE = PREFIX + 'shell-' + VERSION;
const STATIC_CACHE = PREFIX + 'static-' + VERSION;
const OFFLINE_URL = '/offline';
/** The /offline page carries this attribute; anything else (a sign-in redirect) is never cached as the shell. */
const SHELL_MARKER = 'data-v3-offline-shell';
/** Shared with src/v3/offline/store.ts. */
const DB_NAME = 'runsheet-v3-offline';
const SHELL_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const STATIC_MAX_ENTRIES = 300;
const LOGOUT_PATH = '/api/auth/logout';

const STATIC_FILES = new Set(['/favicon.png', '/icon.svg', '/apple-icon.png']);
const STATIC_PREFIXES = ['/_next/static/', '/v3/', '/fonts/'];

/** Requests whose responses must never be cached: anything but GET, APIs, server actions, RSC payloads. */
function neverCached(request, url) {
  if (request.method !== 'GET') return true;
  if (url.pathname.startsWith('/api/')) return true;
  if (url.pathname.startsWith('/_next/data/') || url.pathname.startsWith('/_next/image')) return true;
  if (url.searchParams.has('_rsc')) return true;
  const headers = request.headers;
  return Boolean(headers.get('RSC') || headers.get('Next-Action') || headers.get('Next-Router-State-Tree'));
}

function isStaticAsset(url) {
  if (url.search && !url.pathname.startsWith('/_next/static/')) return false;
  return STATIC_FILES.has(url.pathname) || STATIC_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
}

/**
 * The scripts and stylesheets the shell page loads: tags in the HTML, and the page chunks the React
 * Server Components payload names. Without them the shell cannot start offline.
 */
function shellAssets(html) {
  const urls = new Set();
  const text = html.replace(/&amp;/g, '&');
  for (const match of text.matchAll(/\/_next\/static\/[^"'\\\s<>]+/g)) urls.add(match[0]);
  for (const match of text.matchAll(/["\\](static\/(?:chunks|css|media)\/[^"'\\\s<>]+)/g)) urls.add('/_next/' + match[1]);
  return [...urls];
}

/** Every cache this worker family made, this release's first. */
async function ownedCacheNames() {
  const names = (await caches.keys()).filter((name) => name.startsWith(PREFIX));
  return [...names.filter((name) => name === SHELL_CACHE || name === STATIC_CACHE), ...names.filter((name) => name !== SHELL_CACHE && name !== STATIC_CACHE)];
}

/** The first match in this release's caches, then in an older release's (whose shell may be the only one stored). */
async function matchOwned(request) {
  for (const cacheName of await ownedCacheNames()) {
    const hit = await caches.match(request, { cacheName });
    if (hit) return hit;
  }
  return undefined;
}

/** Deletes the caches of other releases. Only called once this release has a shell of its own, or nothing older has one. */
async function dropOtherReleases() {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== SHELL_CACHE && name !== STATIC_CACHE).map((name) => caches.delete(name)));
}

async function cacheShell(force) {
  const cache = await caches.open(SHELL_CACHE);
  if (!force) {
    const cached = await cache.match(OFFLINE_URL);
    const at = Number(cached && cached.headers.get('x-v3-cached-at'));
    if (cached && Date.now() - at < SHELL_MAX_AGE_MS) return;
  }
  try {
    const response = await fetch(OFFLINE_URL, {
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'follow',
    });
    if (!response.ok || response.redirected) return;
    const html = await response.text();
    if (!html.includes(SHELL_MARKER)) return;
    const assets = shellAssets(html);
    const cached = await Promise.all(
      assets.map(async (url) => {
        if (await cache.match(url)) return true;
        const asset = await fetch(url).catch(() => null);
        if (!asset || !asset.ok) return false;
        await cache.put(url, asset);
        return true;
      }),
    );
    // A shell missing any of its assets cannot start offline: keep the previous one, try again next time.
    if (cached.includes(false)) return;
    await cache.put(
      OFFLINE_URL,
      new Response(html, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'x-v3-cached-at': String(Date.now()),
        },
      }),
    );
    // Assets of an older build are no longer part of the shell.
    const keep = new Set([OFFLINE_URL, ...assets].map((url) => new URL(url, self.location.origin).href));
    for (const key of await cache.keys()) if (!keep.has(key.url)) await cache.delete(key);
    // The new shell is whole, so the old release is no longer needed as a fallback.
    await dropOtherReleases();
  } catch (error) {
    // Offline or the server refused: keep whatever shell there is.
  }
}

async function trimStatic(cache) {
  const keys = await cache.keys();
  const excess = keys.length - STATIC_MAX_ENTRIES;
  for (let i = 0; i < excess; i += 1) await cache.delete(keys[i]);
}

async function cacheFirst(request) {
  // The shell's own assets are kept apart (never trimmed); any of this worker family's caches answers, so an
  // older release's shell (kept while the new one is not stored) can still start offline.
  const cached = await matchOwned(request);
  if (cached) return cached;
  const cache = await caches.open(STATIC_CACHE);
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') {
    await cache.put(request, response.clone());
    await trimStatic(cache);
  }
  return response;
}

async function navigate(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const shell = await matchOwned(OFFLINE_URL);
    return shell || Response.error();
  }
}

/** Sign-out: every cache this worker made, and the offline database, are deleted. */
async function clearAll() {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith(PREFIX)).map((name) => caches.delete(name)));
  await new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(cacheShell(true).then(() => self.skipWaiting()));
});

/**
 * Old releases go only when this release has its own shell, or when no older release has one to lose.
 * If the install could not store the shell (offline, a failed asset), the old shell and its assets stay and
 * the next successful cacheShell deletes them.
 */
async function activate() {
  if (await caches.match(OFFLINE_URL, { cacheName: SHELL_CACHE })) return dropOtherReleases();
  for (const name of await ownedCacheNames()) {
    if (name !== SHELL_CACHE && (await caches.match(OFFLINE_URL, { cacheName: name }))) return;
  }
  return dropOtherReleases();
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    activate().then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'cache-shell') event.waitUntil(cacheShell(Boolean(data.force)));
  else if (data.type === 'clear') event.waitUntil(clearAll());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' && url.pathname.startsWith(LOGOUT_PATH)) {
    // Let the sign-out through untouched; the device copy goes with it.
    event.waitUntil(clearAll());
    return;
  }
  if (neverCached(request, url)) return;
  if (request.mode === 'navigate') {
    event.respondWith(navigate(request));
    return;
  }
  if (isStaticAsset(url)) event.respondWith(cacheFirst(request));
});
`;

const RELEASE_PLACEHOLDER = "'__RELEASE__'";

/** The service worker script for one release (any non-empty string; build id, version, commit). */
export function renderServiceWorker(release: string): string {
  const safe = release.trim();
  if (!/^[0-9A-Za-z._-]+$/.test(safe)) throw new Error('A service worker release is letters, digits, dots, dashes and underscores.');
  return SERVICE_WORKER_TEMPLATE.replace(RELEASE_PLACEHOLDER, () => JSON.stringify(safe));
}

/** What identifies this deploy: the app version, plus the commit when the host provides it. */
export function serviceWorkerRelease(version: string, commit: string | undefined): string {
  const sha = (commit ?? '').replace(/[^0-9A-Za-z]/g, '').slice(0, 12);
  // A pre-release or build suffix in the version (2.1.1-rc.1+x) must not make the release invalid.
  const plain = version.replace(/[^0-9A-Za-z._-]/g, '-');
  return sha ? `${plain}-${sha}` : plain;
}
