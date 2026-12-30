/**
 * The Runsheet service worker, served at /v3-sw.js by src/app/v3-sw.js/route.ts. It is a template so
 * every release names its caches differently: a new release installs next to the old one. A release
 * registers itself in a small durable meta cache at install, which gives releases an order. Older releases'
 * caches (and the shell and assets in them) are deleted only once this release's shell is fully stored: at
 * activate, or, when it was not stored by then, at the next successful cacheShell, which deletes exactly the
 * older names recorded at activate. Install never deletes a cache, and no worker deletes a newer release's
 * caches, so a device always has an offline page even while two releases' workers overlap.
 */
const SERVICE_WORKER_TEMPLATE = String.raw`/*
 * Runsheet Studio service worker (SPEC "Offline and reconciliation").
 *
 * Caches only the app shell (the /offline page) and static assets. API routes, server actions,
 * React Server Component payloads and page HTML from the server are never cached: navigations go
 * to the network, and only when the network fails is the cached shell shown, which reads the last
 * confirmed plans from IndexedDB on the device. Signing out deletes the caches and that database.
 * Unsaved drafts are in another database (src/v3/draft/device) and are kept, so a sign-out the app
 * starts by itself after a version change loses nothing. Only their owner can read them.
 */
const VERSION = '__RELEASE__';
const PREFIX = 'runsheet-v3-';
const SHELL_CACHE = PREFIX + 'shell-' + VERSION;
const STATIC_CACHE = PREFIX + 'static-' + VERSION;
/** Durable bookkeeping (worker memory is lost on restart): when each release registered, and the old caches this one still has to delete. */
const META_CACHE = PREFIX + 'meta';
const RELEASE_KEY = (release) => '/__release/' + encodeURIComponent(release);
const PENDING_KEY = '/__pending/' + encodeURIComponent(VERSION);
const RELEASE_OF_CACHE = /^runsheet-v3-(?:shell|static)-(.+)$/;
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
 * The HTML with the pieces of the React Server Components payload put together after it. The server cuts the
 * payload anywhere, also in the middle of a file name, and page HTML can stand between two pieces. A piece of
 * type 1 is text. One of type 3 is base64, for bytes that are not whole text: file names are plain ASCII, so
 * atob gives them back as they are.
 */
function withWholePayload(html) {
  let payload = '';
  const page = html.replace(/self\.__next_f\.push\(\[([13]),"([^"\\]*(?:\\.[^"\\]*)*)"\]\)/g, (_, type, piece) => {
    payload += type === '3' ? atob(piece) : piece;
    return '';
  });
  return page + '\n' + payload;
}

/**
 * The scripts and stylesheets the shell page loads: tags in the HTML, and the page chunks the React
 * Server Components payload names. Without them the shell cannot start offline.
 */
function shellAssets(html) {
  const urls = new Set();
  const text = withWholePayload(html).replace(/&amp;/g, '&');
  for (const match of text.matchAll(/\/_next\/static\/[^"'\\\s<>]+/g)) urls.add(match[0]);
  for (const match of text.matchAll(/["\\](static\/(?:chunks|css|media)\/[^"'\\\s<>]+)/g)) urls.add('/_next/' + match[1]);
  return [...urls];
}

/** The logos the shell page shows. Asked for here, as a first visit loads them before this worker is there to keep them. */
function shellImages(html) {
  return [...new Set([...withWholePayload(html).matchAll(/["'\\](\/v3\/[^"'\\\s<>]+\.(?:svg|png))/g)].map((match) => match[1]))];
}

async function readMeta(key) {
  const hit = await (await caches.open(META_CACHE)).match(key);
  if (!hit) return null;
  try {
    return JSON.parse(await hit.text());
  } catch (error) {
    return null;
  }
}

async function writeMeta(key, value) {
  await (await caches.open(META_CACHE)).put(key, new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } }));
}

/** Gives this release its place in the order: one after the latest registered release. Kept if already there. */
async function registerRelease() {
  if (await readMeta(RELEASE_KEY(VERSION))) return;
  const meta = await caches.open(META_CACHE);
  let latest = 0;
  for (const key of await meta.keys()) {
    const entry = key.url.includes('/__release/') ? await readMeta(new URL(key.url).pathname) : null;
    if (entry && entry.seq > latest) latest = entry.seq;
  }
  await writeMeta(RELEASE_KEY(VERSION), { seq: latest + 1 });
}

/** The caches of releases that registered before this one (or never registered): the only ones this release may ever delete. */
async function olderCacheNames() {
  const mine = await readMeta(RELEASE_KEY(VERSION));
  if (!mine) return [];
  const older = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name === META_CACHE || name === SHELL_CACHE || name === STATIC_CACHE) continue;
    const match = RELEASE_OF_CACHE.exec(name);
    const entry = match && (await readMeta(RELEASE_KEY(match[1])));
    if (!entry || entry.seq < mine.seq) older.push(name);
  }
  return older;
}

/** Deletes exactly these caches, and the registrations of the releases they belonged to. */
async function deleteCaches(names) {
  const meta = await caches.open(META_CACHE);
  await Promise.all(
    names.map(async (name) => {
      await caches.delete(name);
      const match = RELEASE_OF_CACHE.exec(name);
      if (match) await meta.delete(RELEASE_KEY(match[1]));
    }),
  );
}

/** Deletes the older caches recorded at activate, now that this release's shell is stored. */
async function deleteRecordedCaches() {
  const pending = await readMeta(PENDING_KEY);
  if (!pending || !Array.isArray(pending.names)) return;
  await deleteCaches(pending.names.filter((name) => name !== SHELL_CACHE && name !== STATIC_CACHE && name !== META_CACHE));
  await (await caches.open(META_CACHE)).delete(PENDING_KEY);
}

/** Every cache this worker family made for a release, this release's first. */
async function ownedCacheNames() {
  const names = (await caches.keys()).filter((name) => name.startsWith(PREFIX) && name !== META_CACHE);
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

async function cacheShell(force) {
  const cache = await caches.open(SHELL_CACHE);
  if (!force) {
    const cached = await cache.match(OFFLINE_URL);
    const at = Number(cached && cached.headers.get('x-v3-cached-at'));
    if (cached && Date.now() - at < SHELL_MAX_AGE_MS) return deleteRecordedCaches();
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
    const store = async (url) => {
      if (await cache.match(url)) return true;
      const asset = await fetch(url).catch(() => null);
      if (!asset || !asset.ok) return false;
      await cache.put(url, asset);
      return true;
    };
    const assets = shellAssets(html);
    const images = shellImages(html);
    const [cached] = await Promise.all([Promise.all(assets.map(store)), Promise.all(images.map(store))]);
    // A shell missing any of its assets cannot start offline (one missing a logo can): keep the previous one, try again next time.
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
    const keep = new Set([OFFLINE_URL, ...assets, ...images].map((url) => new URL(url, self.location.origin).href));
    for (const key of await cache.keys()) if (!keep.has(key.url)) await cache.delete(key);
    // The new shell is whole, so the older releases recorded at activate are no longer needed as a fallback.
    await deleteRecordedCaches();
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
  // The shell's own assets are kept apart (never trimmed).
  const own = (await caches.match(request, { cacheName: SHELL_CACHE })) || (await caches.match(request, { cacheName: STATIC_CACHE }));
  if (own) return own;
  // An older release's caches stay while this release's shell is not stored, so that its shell can start offline.
  // A build file's name changes with its content, so any copy is right. Icons and logos keep their name: the
  // network goes first, and the older copy only answers when the network cannot.
  const older = await matchOwned(request);
  if (older && new URL(request.url).pathname.startsWith('/_next/static/')) return older;
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    if (older) return older;
    throw error;
  }
  if (older && !response.ok) return older;
  const cache = await caches.open(STATIC_CACHE);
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
  event.waitUntil(registerRelease().then(() => cacheShell(true)).then(() => self.skipWaiting()));
});

/**
 * Older releases' caches present now go when this release's shell is fully stored. If the install could not
 * store it (offline, a failed asset), they stay and are served offline, their names are recorded durably, and
 * the next successful cacheShell deletes those names (never anything that appeared later).
 */
async function activate() {
  await registerRelease();
  const older = await olderCacheNames();
  if (await caches.match(OFFLINE_URL, { cacheName: SHELL_CACHE })) {
    await deleteCaches(older);
    await (await caches.open(META_CACHE)).delete(PENDING_KEY);
    return;
  }
  const pending = await readMeta(PENDING_KEY);
  const names = new Set([...(pending && Array.isArray(pending.names) ? pending.names : []), ...older]);
  if (names.size) await writeMeta(PENDING_KEY, { names: [...names] });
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
