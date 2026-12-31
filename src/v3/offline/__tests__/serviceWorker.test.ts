import { CLEAR_ALL_COOKIES_QUERY_PARAM } from '@/lib/logoutCookies';
import { DRAFT_DB_NAME } from '@/v3/draft/device/store';
import { OFFLINE_DB_NAME } from '../store';
import { renderServiceWorker, serviceWorkerRelease } from '../serviceWorkerSource';

/**
 * The v3 service worker (src/v3/offline/serviceWorkerSource.ts) run in a sandbox: a fake `self`, Cache Storage, fetch and IndexedDB. The worker
 * must cache only the app shell and static assets, never API, server-action or page responses.
 */
const RELEASE = '2.1.1-abc123';
const SOURCE = renderServiceWorker(RELEASE);
const ORIGIN = 'https://runsheet.test';
const SHELL_HTML = [
  '<html><head><link rel="stylesheet" href="/_next/static/css/app-1.css?dpl=d1" />',
  '<script src="/_next/static/chunks/main-app-2.js?dpl=d1&amp;v=1" async=""></script></head>',
  '<body><div data-v3-offline-shell="">shell</div>',
  '<script>self.__next_f.push([1,"3:I[\\"static/chunks/app/(v3)/offline/page-3.js\\",\\"default\\"]"])</script></body></html>',
].join('');
const SHELL_ASSETS = [
  '/_next/static/css/app-1.css?dpl=d1',
  '/_next/static/chunks/main-app-2.js?dpl=d1&v=1',
  '/_next/static/chunks/app/(v3)/offline/page-3.js',
];

class FakeResponse {
  readonly headers: Map<string, string>;
  constructor(
    readonly body: string,
    init: { status?: number; headers?: Record<string, string>; redirected?: boolean; type?: string } = {},
  ) {
    this.status = init.status ?? 200;
    this.headers = new Map(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    this.redirected = init.redirected ?? false;
    this.type = init.type ?? 'basic';
  }
  status: number;
  redirected: boolean;
  type: string;
  get ok() {
    return this.status >= 200 && this.status < 300;
  }
  async text() {
    return this.body;
  }
  clone() {
    return new FakeResponse(this.body, {
      status: this.status,
      redirected: this.redirected,
      type: this.type,
      headers: Object.fromEntries(this.headers),
    });
  }
  static error() {
    return new FakeResponse('', { status: 0, type: 'error' });
  }
}

type Key = string | { url: string };
const href = (key: Key) => new URL(typeof key === 'string' ? key : key.url, ORIGIN).href;

function fakeCaches() {
  const stores = new Map<string, Map<string, FakeResponse>>();
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      match: async (key: Key) => store.get(href(key)),
      put: async (key: Key, response: FakeResponse) => void store.set(href(key), response),
      keys: async () => [...store.keys()].map((url) => ({ url })),
      delete: async (key: Key) => store.delete(href(key)),
    };
  };
  return {
    stores,
    open,
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (key: Key, options?: { cacheName?: string }) => {
      const names = options?.cacheName ? [options.cacheName] : [...stores.keys()];
      for (const name of names) {
        const hit = stores.get(name)?.get(href(key));
        if (hit) return hit;
      }
      return undefined;
    },
    /** Every stored URL except the worker's own bookkeeping cache. */
    urls: () => [...stores].filter(([name]) => name !== 'runsheet-v3-meta').flatMap(([, s]) => [...s.keys()]),
  };
}

interface FakeRequest {
  url: string;
  method: string;
  mode: string;
  headers: { get: (name: string) => string | null };
}

function request(url: string, init: { method?: string; mode?: string; headers?: Record<string, string> } = {}): FakeRequest {
  const headers = new Map(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    url: new URL(url, ORIGIN).href,
    method: init.method ?? 'GET',
    mode: init.mode ?? 'cors',
    headers: { get: (n) => headers.get(n.toLowerCase()) ?? null },
  };
}

function boot(
  network: (input: string | FakeRequest) => Promise<FakeResponse>,
  options: { release?: string; caches?: ReturnType<typeof fakeCaches> } = {},
) {
  const listeners = new Map<string, (event: unknown) => void>();
  const caches = options.caches ?? fakeCaches();
  const source = options.release ? renderServiceWorker(options.release) : SOURCE;
  const deleted: string[] = [];
  const indexedDB = {
    deleteDatabase: (name: string) => {
      deleted.push(name);
      const req: { onsuccess?: () => void; onerror?: () => void; onblocked?: () => void } = {};
      setTimeout(() => req.onsuccess?.(), 0);
      return req;
    },
  };
  const fetch = jest.fn(network);
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    skipWaiting: jest.fn(async () => undefined),
    clients: { claim: jest.fn(async () => undefined) },
  };
  new Function('self', 'caches', 'fetch', 'indexedDB', 'Response', source)(self, caches, fetch, indexedDB, FakeResponse);

  const dispatchFetch = async (req: FakeRequest) => {
    let responded: Promise<FakeResponse> | undefined;
    const waits: Promise<unknown>[] = [];
    listeners.get('fetch')!({
      request: req,
      respondWith: (p: Promise<FakeResponse>) => (responded = p),
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);
    return { response: responded ? await responded : undefined, intercepted: responded !== undefined };
  };
  const dispatch = async (type: string, data?: unknown) => {
    const waits: Promise<unknown>[] = [];
    listeners.get(type)!({ data, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  return { caches, fetch, deleted, dispatchFetch, dispatch, self };
}

const offline = () => Promise.reject(new TypeError('Failed to fetch'));
/** The release caches in storage, without the worker's own bookkeeping cache. */
const releaseCaches = async (caches: ReturnType<typeof fakeCaches>) => (await caches.keys()).filter((name) => name !== 'runsheet-v3-meta').sort();

describe('v3 service worker', () => {
  it('uses the same IndexedDB name as the offline store', () => {
    expect(SOURCE).toContain(`const DB_NAME = '${OFFLINE_DB_NAME}';`);
  });

  describe('release', () => {
    const shellNetwork = async (input: string | FakeRequest) =>
      new FakeResponse(typeof input === 'string' && input === '/offline' ? SHELL_HTML : 'asset');

    it('names the caches after the release, so two releases never share one', async () => {
      const one = boot(shellNetwork, { release: '2.1.0-aaa' });
      const two = boot(shellNetwork, { release: '2.1.1-bbb' });
      await one.dispatch('install');
      await two.dispatch('install');
      expect(await releaseCaches(one.caches)).toEqual(['runsheet-v3-shell-2.1.0-aaa']);
      expect(await releaseCaches(two.caches)).toEqual(['runsheet-v3-shell-2.1.1-bbb']);
      expect(renderServiceWorker('2.1.0-aaa')).not.toBe(renderServiceWorker('2.1.1-bbb'));
    });

    it('on activate deletes the caches of an older release and keeps its own', async () => {
      const shared = fakeCaches();
      const old = boot(shellNetwork, { release: '2.1.0-aaa', caches: shared });
      await old.dispatch('install');
      await shared.open('runsheet-v3-static-2.1.0-aaa');
      await shared.open('runsheet-v3-static-v1');
      await shared.open('someone-elses-cache');
      expect(await shared.keys()).toEqual(
        expect.arrayContaining(['runsheet-v3-shell-2.1.0-aaa', 'runsheet-v3-static-2.1.0-aaa', 'runsheet-v3-static-v1']),
      );

      const next = boot(shellNetwork, { release: '2.1.1-bbb', caches: shared });
      await next.dispatch('install');
      await next.dispatch('activate');
      expect(await releaseCaches(shared)).toEqual(['runsheet-v3-shell-2.1.1-bbb', 'someone-elses-cache']);
      expect(next.self.clients.claim).toHaveBeenCalled();
    });

    it('fetches the new icons at the same URLs after a patch release activates', async () => {
      const urls = ['/favicon.png', '/icon.svg', '/apple-icon.png', '/v3/logo/runsheet-icon-on-dark.svg'];
      const shared = fakeCaches();
      const old = boot(shellNetwork, { release: '2.17.9', caches: shared });
      await old.dispatch('install');
      await old.dispatch('activate');
      for (const url of urls) {
        await old.dispatchFetch(request(url));
        expect((await shared.match(url, { cacheName: 'runsheet-v3-static-2.17.9' }))?.body).toBe('asset');
      }

      const next = boot(async (input) => {
        if (typeof input === 'string') return shellNetwork(input);
        return new FakeResponse(`new asset: ${input.url}`);
      }, { release: '2.17.10', caches: shared });
      await next.dispatch('install');
      await next.dispatch('activate');
      for (const url of urls) {
        const { response } = await next.dispatchFetch(request(url));
        expect(response?.body).toBe(`new asset: ${ORIGIN}${url}`);
      }
      expect(await shared.keys()).not.toContain('runsheet-v3-static-2.17.9');
    });

    describe('a release whose shell did not download', () => {
      const OLD = 'runsheet-v3-shell-2.1.0-aaa';
      const OLD_HTML = SHELL_HTML.replace('page-3.js', 'page-old.js');
      const OLD_ASSET = `${ORIGIN}/_next/static/chunks/app/(v3)/offline/page-old.js`;
      let up = true;
      let broken = '';
      const network = async (input: string | FakeRequest) => {
        const url = typeof input === 'string' ? input : input.url;
        if (!up) return offline();
        if (url === '/offline') return new FakeResponse(SHELL_HTML);
        return url === broken ? new FakeResponse('down', { status: 503 }) : new FakeResponse('asset');
      };
      const installOld = async () => {
        const shared = fakeCaches();
        const oldRelease = boot(async (input) => (input === '/offline' ? new FakeResponse(OLD_HTML) : new FakeResponse('asset')), {
          release: '2.1.0-aaa',
          caches: shared,
        });
        await oldRelease.dispatch('install');
        return shared;
      };

      beforeEach(() => {
        up = true;
        broken = '';
      });

      it('keeps the previous shell and its assets through activate, and serves them offline', async () => {
        const shared = await installOld();
        expect(shared.urls()).toContain(OLD_ASSET);
        up = false;
        const next = boot(network, { release: '2.1.1-bbb', caches: shared });
        await next.dispatch('install');
        await next.dispatch('activate');
        expect(await shared.keys()).toContain(OLD);
        const { response } = await next.dispatchFetch(request('/services/2291', { mode: 'navigate' }));
        expect(await response!.text()).toBe(OLD_HTML);
        const asset = await next.dispatchFetch(request('/_next/static/chunks/app/(v3)/offline/page-old.js'));
        expect(asset.response!.ok).toBe(true);
        expect(next.self.clients.claim).toHaveBeenCalled();
      });

      it('keeps the previous shell when an asset of the new shell fails at install', async () => {
        const shared = await installOld();
        broken = SHELL_ASSETS[1];
        const next = boot(network, { release: '2.1.1-bbb', caches: shared });
        await next.dispatch('install');
        await next.dispatch('activate');
        expect(await shared.keys()).toContain(OLD);
        expect(await shared.match('/offline', { cacheName: 'runsheet-v3-shell-2.1.1-bbb' })).toBeUndefined();
        up = false;
        const { response } = await next.dispatchFetch(request('/services/2291', { mode: 'navigate' }));
        expect(await response!.text()).toBe(OLD_HTML);
      });

      it('deletes the old release caches when the new shell is later stored', async () => {
        const shared = await installOld();
        await shared.open('someone-elses-cache');
        up = false;
        const next = boot(network, { release: '2.1.1-bbb', caches: shared });
        await next.dispatch('install');
        await next.dispatch('activate');
        up = true;
        await next.dispatch('message', { type: 'cache-shell' });
        expect(await releaseCaches(shared)).toEqual(['runsheet-v3-shell-2.1.1-bbb', 'someone-elses-cache']);
        up = false;
        const { response } = await next.dispatchFetch(request('/services/2291', { mode: 'navigate' }));
        expect(await response!.text()).toBe(SHELL_HTML);
      });

      it('deletes the old release at activate when the new shell stored fine', async () => {
        const shared = await installOld();
        const next = boot(network, { release: '2.1.1-bbb', caches: shared });
        await next.dispatch('install');
        await next.dispatch('activate');
        expect(await releaseCaches(shared)).toEqual(['runsheet-v3-shell-2.1.1-bbb']);
      });

      it('deletes the recorded old caches after a worker restart, and nothing that appeared later', async () => {
        const shared = await installOld();
        up = false;
        const next = boot(network, { release: '2.1.1-bbb', caches: shared });
        await next.dispatch('install');
        await next.dispatch('activate');
        // A still newer release installs next to it (its shell is stored) after this one activated.
        up = true;
        const newest = boot(network, { release: '2.1.2-ccc', caches: shared });
        await newest.dispatch('install');
        up = false;
        // The worker is stopped and started again: only durable state is left.
        const restarted = boot(network, { release: '2.1.1-bbb', caches: shared });
        up = true;
        await restarted.dispatch('message', { type: 'cache-shell' });
        const names = await shared.keys();
        expect(names).not.toContain(OLD);
        expect(names).toEqual(expect.arrayContaining(['runsheet-v3-shell-2.1.1-bbb', 'runsheet-v3-shell-2.1.2-ccc']));
      });

      it('does not delete anything at install, even when the new shell stored fine', async () => {
        const shared = await installOld();
        const next = boot(network, { release: '2.1.1-bbb', caches: shared });
        await next.dispatch('install');
        expect(await shared.keys()).toEqual(expect.arrayContaining([OLD, 'runsheet-v3-shell-2.1.1-bbb']));
      });

      it('an older worker activating late does not delete the caches of a newer release', async () => {
        const shared = fakeCaches();
        const older = boot(network, { release: '2.1.1-bbb', caches: shared });
        const newer = boot(network, { release: '2.1.2-ccc', caches: shared });
        await older.dispatch('install');
        await newer.dispatch('install');
        await older.dispatch('activate');
        expect(await shared.keys()).toEqual(expect.arrayContaining(['runsheet-v3-shell-2.1.2-ccc']));
        await newer.dispatch('activate');
        expect(await releaseCaches(shared)).toEqual(['runsheet-v3-shell-2.1.2-ccc']);
      });
    });

    describe('two releases whose workers overlap', () => {
      const OLD = 'runsheet-v3-shell-2.1.1-bbb';
      const NEW = 'runsheet-v3-shell-2.1.2-ccc';
      const NEW_HTML = SHELL_HTML.replace('page-3.js', 'page-new.js');
      const OLD_HTML = SHELL_HTML.replace('page-3.js', 'page-old.js');
      /** A network whose /offline answer is held until released, so a test decides which worker finishes first. */
      const held = (html: string) => {
        let release: () => void = () => undefined;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const network = async (input: string | FakeRequest) => {
          const url = typeof input === 'string' ? input : input.url;
          if (url !== '/offline') return new FakeResponse('asset');
          await gate;
          return new FakeResponse(html);
        };
        return { network, release };
      };
      const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
      /** What the device shows with no network, through a worker of the given release that shares the storage. */
      const offlinePage = async (shared: ReturnType<typeof fakeCaches>, release: string) => {
        const sw = boot(offline, { release, caches: shared });
        const { response } = await sw.dispatchFetch(request('/services/2291', { mode: 'navigate' }));
        return response!.text();
      };
      const running = async () => {
        const shared = fakeCaches();
        const live = boot(async (input) => new FakeResponse(input === '/offline' ? OLD_HTML : 'asset'), { release: '2.1.1-bbb', caches: shared });
        await live.dispatch('install');
        await live.dispatch('activate');
        return { shared };
      };

      it('the old worker finishing its refresh before the new install does, leaves both releases whole', async () => {
        const { shared } = await running();
        const oldRefresh = held(OLD_HTML);
        const oldWorker = boot(oldRefresh.network, { release: '2.1.1-bbb', caches: shared });
        const newInstall = held(NEW_HTML);
        const newWorker = boot(newInstall.network, { release: '2.1.2-ccc', caches: shared });
        const installing = newWorker.dispatch('install');
        await settled();
        const refreshing = oldWorker.dispatch('message', { type: 'cache-shell', force: true });
        await settled();
        oldRefresh.release();
        await refreshing;
        expect(await shared.keys()).toEqual(expect.arrayContaining([OLD, NEW]));
        expect(await offlinePage(shared, '2.1.1-bbb')).toBe(OLD_HTML);
        newInstall.release();
        await installing;
        await newWorker.dispatch('activate');
        expect(await releaseCaches(shared)).toEqual([NEW]);
        expect(await offlinePage(shared, '2.1.2-ccc')).toBe(NEW_HTML);
      });

      it('the new worker installing and activating before the old refresh finishes keeps the new release', async () => {
        const { shared } = await running();
        const oldRefresh = held(OLD_HTML);
        const oldWorker = boot(oldRefresh.network, { release: '2.1.1-bbb', caches: shared });
        const refreshing = oldWorker.dispatch('message', { type: 'cache-shell', force: true });
        await settled();
        const newWorker = boot(async (input) => new FakeResponse(input === '/offline' ? NEW_HTML : 'asset'), { release: '2.1.2-ccc', caches: shared });
        await newWorker.dispatch('install');
        await newWorker.dispatch('activate');
        expect(await releaseCaches(shared)).toEqual([NEW]);
        // The old worker finishes after the new release activated and took the old caches away.
        oldRefresh.release();
        await refreshing;
        expect(await releaseCaches(shared)).toEqual([NEW]);
        expect(await shared.match('/offline', { cacheName: NEW })).toBeDefined();
        expect(await offlinePage(shared, '2.1.2-ccc')).toBe(NEW_HTML);
      });

      it('an old refresh that finishes while the new install has not stored its shell leaves a servable page', async () => {
        const { shared } = await running();
        const oldRefresh = held(OLD_HTML);
        const oldWorker = boot(oldRefresh.network, { release: '2.1.1-bbb', caches: shared });
        const newWorker = boot(async (input) => (input === '/offline' ? offline() : new FakeResponse('asset')), { release: '2.1.2-ccc', caches: shared });
        const refreshing = oldWorker.dispatch('message', { type: 'cache-shell', force: true });
        await newWorker.dispatch('install');
        await newWorker.dispatch('activate');
        oldRefresh.release();
        await refreshing;
        expect(await shared.keys()).toEqual(expect.arrayContaining([OLD]));
        expect(await offlinePage(shared, '2.1.1-bbb')).toBe(OLD_HTML);
        expect(await offlinePage(shared, '2.1.2-ccc')).toBe(OLD_HTML);
      });
    });

    it('keeps its own static cache when it activates', async () => {
      const sw = boot(shellNetwork, { release: '2.1.1-bbb' });
      await sw.dispatchFetch(request('/_next/static/chunks/app-123.js'));
      await sw.dispatch('activate');
      expect(await releaseCaches(sw.caches)).toEqual(['runsheet-v3-static-2.1.1-bbb']);
    });

    it('only accepts a plain release string, so it cannot break out of the script', () => {
      expect(() => renderServiceWorker("x'; evil(); '")).toThrow();
      expect(() => renderServiceWorker('')).toThrow();
    });

    it('builds the release from the app version and the commit', () => {
      expect(serviceWorkerRelease('2.1.1', 'abcdef1234567890abcdef')).toBe('2.1.1-abcdef123456');
      expect(serviceWorkerRelease('2.1.1', undefined)).toBe('2.1.1');
      expect(serviceWorkerRelease('2.1.1', '')).toBe('2.1.1');
      expect(renderServiceWorker(serviceWorkerRelease('2.2.0-rc.1+build 5', 'abc'))).toContain('2.2.0-rc.1-build-5-abc');
    });
  });

  describe('a script name cut in two by the page data', () => {
    /** Next writes the page data in pieces, cut anywhere: here in the middle of a script name, with page HTML between the pieces. */
    const CUT_HTML = SHELL_HTML.replace(
      'offline/page-3.js',
      () => 'offline/page-"])</script><div hidden id="S:0"></div><script nonce="n">self.__next_f.push([1,"3.js',
    );
    const ICON = '/v3/logo/runsheet-icon-on-dark.svg';
    const OLD_STATIC = 'runsheet-v3-static-2.18.0-aaa';
    const known = new Set(SHELL_ASSETS);
    /** Only whole names exist on the server, as on the live site. */
    const network = async (input: string | FakeRequest) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === '/offline') return new FakeResponse(CUT_HTML);
      if (url.startsWith('/_next/') && !known.has(url)) return new FakeResponse('no such file', { status: 404 });
      return new FakeResponse(`new: ${url}`);
    };
    /** A device left by the fault: the old icon is stored, the old shell has its scripts but no offline page. */
    const stuck = async () => {
      const shared = fakeCaches();
      await (await shared.open(OLD_STATIC)).put(ICON, new FakeResponse('old icon'));
      await (await shared.open('runsheet-v3-shell-2.18.0-aaa')).put('/_next/static/chunks/old.js', new FakeResponse('old script'));
      return shared;
    };

    /** The same cut, with the end of the name in a piece Next wrote as base64. */
    const BINARY_CUT_HTML = CUT_HTML.replace(/push\(\[1,"(3\.js[^<]*)"\]\)/, (_, end: string) => `push([3,"${btoa(end.replace(/\\"/g, '"'))}"])`);

    it.each([
      ['text', CUT_HTML],
      ['base64', BINARY_CUT_HTML],
    ])('stores the whole shell when the rest of the name comes as %s', async (kind, html) => {
      expect(html.includes('push([3,')).toBe(kind === 'base64');
      const sw = boot(async (input) => (input === '/offline' ? new FakeResponse(html) : network(input)));
      await sw.dispatch('install');
      expect(sw.caches.urls().sort()).toEqual([`${ORIGIN}/offline`, ...SHELL_ASSETS.map((url) => new URL(url, ORIGIN).href)].sort());
    });

    it('heals a device stuck on an older release, and leaves the saved runsheets alone', async () => {
      const shared = await stuck();
      const next = boot(network, { release: '2.18.2-ccc', caches: shared });
      await next.dispatch('install');
      await next.dispatch('activate');
      expect(await releaseCaches(shared)).toEqual(['runsheet-v3-shell-2.18.2-ccc']);
      expect((await next.dispatchFetch(request(ICON))).response!.body).toBe(`new: ${ORIGIN}${ICON}`);
      expect(next.deleted).toEqual([]);

      next.fetch.mockImplementation(offline);
      const { response } = await next.dispatchFetch(request('/services/2291', { mode: 'navigate' }));
      expect(response!.body).toBe(CUT_HTML);
    });

    it('shows the new icon online although the new shell could not be stored, and the stored one offline', async () => {
      const shared = await stuck();
      const next = boot(async (input) => (input === '/offline' ? new FakeResponse('down', { status: 503 }) : network(input)), {
        release: '2.18.2-ccc',
        caches: shared,
      });
      await next.dispatch('install');
      await next.dispatch('activate');
      expect(await shared.keys()).toContain(OLD_STATIC);
      next.fetch.mockImplementationOnce(offline);
      expect((await next.dispatchFetch(request(ICON))).response!.body).toBe('old icon');
      next.fetch.mockImplementationOnce(async () => new FakeResponse('down', { status: 503 }));
      expect((await next.dispatchFetch(request(ICON))).response!.body).toBe('old icon');
      expect((await next.dispatchFetch(request(ICON))).response!.body).toBe(`new: ${ORIGIN}${ICON}`);
      // Its own copy answers from now on, also with the network off.
      next.fetch.mockImplementation(offline);
      expect((await next.dispatchFetch(request(ICON))).response!.body).toBe(`new: ${ORIGIN}${ICON}`);
      // A script's name changes with its content: an older copy is the same file, so a page still open keeps working.
      expect((await next.dispatchFetch(request('/_next/static/chunks/old.js'))).response!.body).toBe('old script');
    });
  });

  it.each([
    ['a server action (POST)', request('/services/2291', { method: 'POST', headers: { 'Next-Action': 'abc' } })],
    ['an API route', request('/api/runsheet-export/2291')],
    ['a team grid photo', request('/api/v3/roster/photo?groupId=5001&personId=101')],
    ['a picker photo', request('/api/v3/roster/photo/picker?groupId=5001&personId=101')],
    ['a key role photo', request('/api/v3/keyRoles/photo?channelId=10&personId=101')],
    ['an RSC payload by header', request('/services/2291', { headers: { RSC: '1' } })],
    ['an RSC payload by query', request('/services/2291?_rsc=xyz')],
    ['a server action GET by header', request('/services/2291', { headers: { 'Next-Action': 'abc' } })],
    ['another origin', request('https://cdn.example.org/_next/static/x.js')],
    ['an image optimisation response', request('/_next/image?url=%2Fimg%2Fa.png&w=64&q=75')],
  ])('never touches %s', async (_label, req) => {
    const sw = boot(async () => new FakeResponse('server data'));
    const { intercepted } = await sw.dispatchFetch(req);
    expect(intercepted).toBe(false);
    expect(sw.caches.urls()).toEqual([]);
    expect(await sw.caches.keys()).toEqual([]);
  });

  it('sends page navigations to the network and caches nothing from them', async () => {
    const sw = boot(async () => new FakeResponse('<html>Sunday Service plan</html>'));
    const { response } = await sw.dispatchFetch(request('/services/2291', { mode: 'navigate' }));
    expect(await response!.text()).toContain('Sunday Service plan');
    expect(sw.caches.urls()).toEqual([]);
  });

  it('shows the cached shell when a navigation cannot reach the network', async () => {
    let up = true;
    const sw = boot(async (input) => {
      if (!up) return offline();
      return typeof input === 'string' && input === '/offline' ? new FakeResponse(SHELL_HTML) : new FakeResponse('page');
    });
    await sw.dispatch('install');
    expect(sw.caches.urls().sort()).toEqual([`${ORIGIN}/offline`, ...SHELL_ASSETS.map((url) => new URL(url, ORIGIN).href)].sort());
    up = false;
    const { response } = await sw.dispatchFetch(request('/services/2291', { mode: 'navigate' }));
    expect(await response!.text()).toBe(SHELL_HTML);
    // The shell can start: its scripts and styles come from the cache with the network gone.
    for (const url of SHELL_ASSETS) {
      const asset = await sw.dispatchFetch(request(url));
      expect(asset.response!.ok).toBe(true);
    }
  });

  describe('the logo of the offline page (issue 659)', () => {
    const LOGO = '/v3/logo/runsheet-icon-on-dark.svg';
    const WITH_LOGO = SHELL_HTML.replace('shell</div>', `<img src="${LOGO}" alt=""/>shell</div>`);
    const site = (logoUp: () => boolean) => async (input: string | FakeRequest) => {
      const url = typeof input === 'string' ? input : new URL(input.url).pathname;
      if (url === LOGO) return logoUp() ? new FakeResponse('logo') : new FakeResponse('down', { status: 503 });
      return new FakeResponse(url === '/offline' ? WITH_LOGO : 'asset');
    };

    it('is kept from the first visit, though the page loaded it before the worker was there', async () => {
      // An empty browser. The page's own request for the logo does not reach the worker.
      const sw = boot(site(() => true));
      await sw.dispatch('install');
      await sw.dispatch('activate');
      sw.fetch.mockImplementation(offline);
      expect(await (await sw.dispatchFetch(request('/', { mode: 'navigate' }))).response!.text()).toBe(WITH_LOGO);
      expect(await (await sw.dispatchFetch(request(LOGO))).response!.text()).toBe('logo');
    });

    it('does not keep the page from being stored when it cannot be loaded, and comes with the next refresh', async () => {
      let up = false;
      const sw = boot(site(() => up));
      await sw.dispatch('install');
      expect(await sw.caches.match('/offline')).toBeDefined();
      expect(await sw.caches.match(LOGO)).toBeUndefined();
      up = true;
      await sw.dispatch('message', { type: 'cache-shell', force: true });
      expect(await sw.caches.match(LOGO)).toBeDefined();
    });
  });

  it('drops the assets of an older shell when the shell is refreshed', async () => {
    let html = SHELL_HTML;
    const sw = boot(async (input) => new FakeResponse(typeof input === 'string' && input === '/offline' ? html : 'asset'));
    await sw.dispatch('install');
    html = SHELL_HTML.replace('page-3.js', 'page-4.js');
    await sw.dispatch('message', { type: 'cache-shell', force: true });
    const urls = sw.caches.urls();
    expect(urls).toContain(`${ORIGIN}/_next/static/chunks/app/(v3)/offline/page-4.js`);
    expect(urls).not.toContain(`${ORIGIN}/_next/static/chunks/app/(v3)/offline/page-3.js`);
  });

  it('answers a network error when there is no shell yet', async () => {
    const sw = boot(offline);
    const { response } = await sw.dispatchFetch(request('/services/2291', { mode: 'navigate' }));
    expect(response!.type).toBe('error');
  });

  it('caches the shell only from the real offline page', async () => {
    const redirected = boot(async () => new FakeResponse(SHELL_HTML, { redirected: true }));
    await redirected.dispatch('install');
    expect(redirected.caches.urls()).toEqual([]);

    const signIn = boot(async () => new FakeResponse('<html>Sign in</html>'));
    await signIn.dispatch('install');
    expect(signIn.caches.urls()).toEqual([]);

    const failed = boot(async () => new FakeResponse(SHELL_HTML, { status: 500 }));
    await failed.dispatch('install');
    expect(failed.caches.urls()).toEqual([]);
  });

  it('refreshes the shell on request only when it is old or forced', async () => {
    const sw = boot(async () => new FakeResponse(SHELL_HTML));
    await sw.dispatch('install');
    sw.fetch.mockClear();
    await sw.dispatch('message', { type: 'cache-shell' });
    expect(sw.fetch).not.toHaveBeenCalled();
    await sw.dispatch('message', { type: 'cache-shell', force: true });
    expect(sw.fetch).toHaveBeenCalledTimes(1);
    sw.fetch.mockClear();
    const now = Date.now();
    const later = jest.spyOn(Date, 'now').mockReturnValue(now + 7 * 60 * 60 * 1000);
    try {
      await sw.dispatch('message', { type: 'cache-shell' });
    } finally {
      later.mockRestore();
    }
    expect(sw.fetch).toHaveBeenCalledWith('/offline', expect.anything());
  });

  it('keeps the previous shell when one of the new shell assets cannot be fetched', async () => {
    let html = SHELL_HTML;
    let broken = '';
    const sw = boot(async (input) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === '/offline') return new FakeResponse(html);
      return url === broken ? new FakeResponse('down', { status: 500 }) : new FakeResponse('asset');
    });
    await sw.dispatch('install');
    html = SHELL_HTML.replace('page-3.js', 'page-4.js');
    broken = '/_next/static/chunks/app/(v3)/offline/page-4.js';
    await sw.dispatch('message', { type: 'cache-shell', force: true });
    // The page that cannot start is not stored: the old shell and its assets stay.
    const shell = await sw.caches.match('/offline', { cacheName: `runsheet-v3-shell-${RELEASE}` });
    expect(await shell!.text()).toBe(SHELL_HTML);
    expect(sw.caches.urls()).toContain(`${ORIGIN}/_next/static/chunks/app/(v3)/offline/page-3.js`);
  });

  it('stores no shell on a first install when an asset fails, and completes it on the next request', async () => {
    let down = true;
    const sw = boot(async (input) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === '/offline') return new FakeResponse(SHELL_HTML);
      return down && url === SHELL_ASSETS[1] ? new FakeResponse('down', { status: 503 }) : new FakeResponse('asset');
    });
    await sw.dispatch('install');
    expect(sw.caches.urls()).not.toContain(`${ORIGIN}/offline`);
    // Not marked fresh: an ordinary request (not forced) tries again within the six hours.
    down = false;
    await sw.dispatch('message', { type: 'cache-shell' });
    expect(sw.caches.urls().sort()).toEqual([`${ORIGIN}/offline`, ...SHELL_ASSETS.map((url) => new URL(url, ORIGIN).href)].sort());
  });

  it('serves static assets from the cache after the first load', async () => {
    const sw = boot(async () => new FakeResponse('chunk'));
    const asset = request('/_next/static/chunks/app-123.js');
    const first = await sw.dispatchFetch(asset);
    expect(await first.response!.text()).toBe('chunk');
    sw.fetch.mockImplementation(offline);
    const again = await sw.dispatchFetch(asset);
    expect(await again.response!.text()).toBe('chunk');
    expect(sw.caches.urls()).toEqual([asset.url]);
  });

  it('treats the V3 logos and app icons as static assets', async () => {
    const sw = boot(async () => new FakeResponse('<svg/>'));
    expect((await sw.dispatchFetch(request('/v3/logo/runsheet-icon.svg'))).intercepted).toBe(true);
    expect((await sw.dispatchFetch(request('/icon.svg'))).intercepted).toBe(true);
    expect((await sw.dispatchFetch(request('/services/2291'))).intercepted).toBe(false);
  });

  it('does not cache a failed or opaque asset response', async () => {
    const sw = boot(async () => new FakeResponse('missing', { status: 404 }));
    await sw.dispatchFetch(request('/_next/static/chunks/gone.js'));
    expect(sw.caches.urls()).toEqual([]);
  });

  it('deletes its caches and the offline database on sign-out, and lets the sign-out through', async () => {
    const sw = boot(async () => new FakeResponse(SHELL_HTML));
    await sw.dispatch('install');
    await sw.dispatchFetch(request('/_next/static/chunks/a.js'));
    expect(sw.caches.urls()).toHaveLength(2 + SHELL_ASSETS.length);

    const { intercepted } = await sw.dispatchFetch(request('/api/auth/logout?returnTo=%2F', { mode: 'navigate' }));
    expect(intercepted).toBe(false);
    expect(sw.caches.urls()).toEqual([]);
    expect(sw.deleted).toEqual([OFFLINE_DB_NAME]);
  });

  it('keeps the drafts database when the app signs out by itself after a version change', async () => {
    const sw = boot(async () => new FakeResponse(SHELL_HTML));
    await sw.dispatch('install');
    await sw.dispatchFetch(request(`/api/auth/logout?${CLEAR_ALL_COOKIES_QUERY_PARAM}=1&returnTo=%2F`, { mode: 'navigate' }));
    await sw.dispatch('message', { type: 'clear' });

    expect(DRAFT_DB_NAME).not.toBe(OFFLINE_DB_NAME);
    expect(sw.deleted).toEqual([OFFLINE_DB_NAME, OFFLINE_DB_NAME]);
    expect(sw.caches.urls()).toEqual([]);
  });

  it('clears on a clear message too', async () => {
    const sw = boot(async () => new FakeResponse(SHELL_HTML));
    await sw.dispatch('install');
    await sw.dispatch('message', { type: 'clear' });
    expect(sw.caches.urls()).toEqual([]);
    expect(sw.deleted).toEqual([OFFLINE_DB_NAME]);
  });

  it('drops caches from older versions when it activates with its shell stored', async () => {
    const sw = boot(async () => new FakeResponse(SHELL_HTML));
    await sw.dispatch('install');
    await (await sw.caches.open('runsheet-v3-static-v0')).put('/x.js', new FakeResponse('old'));
    await (await sw.caches.open('someone-elses-cache')).put('/y.js', new FakeResponse('keep'));
    await sw.dispatch('activate');
    expect(await releaseCaches(sw.caches)).toEqual(['runsheet-v3-shell-2.1.1-abc123', 'someone-elses-cache']);
  });
});
