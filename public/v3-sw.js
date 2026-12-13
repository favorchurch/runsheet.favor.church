/*
 * Runsheet Studio service worker (SPEC "Offline and reconciliation").
 *
 * Caches only the app shell (the /offline page) and static assets. API routes, server actions,
 * React Server Component payloads and page HTML from the server are never cached: navigations go
 * to the network, and only when the network fails is the cached shell shown, which reads the last
 * confirmed plans from IndexedDB on the device. Signing out deletes the caches and that database.
 */
const VERSION = 'v1';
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
    await cache.put(
      OFFLINE_URL,
      new Response(html, {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'x-v3-cached-at': String(Date.now()),
        },
      }),
    );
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
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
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
    const shell = await caches.match(OFFLINE_URL, { cacheName: SHELL_CACHE });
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

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith(PREFIX) && name !== SHELL_CACHE && name !== STATIC_CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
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
