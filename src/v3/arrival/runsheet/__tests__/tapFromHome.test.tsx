/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { act, render, screen } from '@testing-library/react';
import { startTransition, use, useState, type ComponentType, type ReactNode } from 'react';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { OfflineSupport } from '@/v3/offline/OfflineSupport';
import { OfflineStore, createMemoryArea } from '@/v3/offline/store';
import { AppShell } from '@/v3/shell/AppShell';
import { toConfirmedPerson } from '@/v3/shell/confirmedPerson';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { AuthUser } from '@/types/AuthUser';
import { HomeStage } from '../../home/HomeStage';
import { preload } from '../../home/preload/preloads';

/*
 * What a tap shows before the server has answered (issue 644). Next itself decides that from where the layout
 * and loading files are, so this runs the installed Next: its server walk over the files in src/app/(v3), its
 * router's prefetch store and navigation, and its layout router. Only the network, the pages and the shell's
 * gate are stood in for. The tests that name a wrong shape fail when the files are where they were in 2.18.0.
 */
let mockStore: OfflineStore;
const mockServer = jest.fn();
jest.mock('next/dist/client/components/router-reducer/fetch-server-response', () => ({
  fetchServerResponse: (...args: unknown[]) => mockServer(...args),
}));
jest.mock('next/dist/client/components/app-router-instance', () => ({ getCurrentAppRouterState: () => state }));
// Only server actions use it here, and none runs.
jest.mock('react-server-dom-webpack/client', () => ({}), { virtual: true });
// Next's fetch cache: it needs a server's globals, and no file here sets a revalidate time.
jest.mock('next/dist/server/lib/patch-fetch', () => ({ validateRevalidate: () => undefined }));
jest.mock('@/v3/offline/store', () => ({
  ...jest.requireActual('@/v3/offline/store'),
  getOfflineStore: async () => mockStore,
}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/arrival/runsheet/saved.css', () => ({}));
jest.mock('@/v3/services/services.css', () => ({}));

// Read by Next's prefetch store when it loads. next.config.js has the same two minutes.
process.env.__NEXT_CLIENT_ROUTER_DYNAMIC_STALETIME = '120';
process.env.__NEXT_CLIENT_ROUTER_STATIC_STALETIME = '120';

/* eslint-disable @typescript-eslint/no-explicit-any -- Next's internals have no public types. */
const next = (name: string) => jest.requireActual<any>(`next/dist/${name}`);
const { walkTreeWithFlightRouterState } = next('server/app-render/walk-tree-with-flight-router-state');
const { createFlightRouterStateFromLoaderTree } = next('server/app-render/create-flight-router-state-from-loader-tree');
const { normalizeFlightData } = next('client/flight-data-helpers');
const { navigateReducer } = next('client/components/router-reducer/reducers/navigate-reducer');
const { prefetchReducer } = next('client/components/router-reducer/reducers/prefetch-reducer');
const { fillLazyItemsTillLeafWithHead } = next('client/components/router-reducer/fill-lazy-items-till-leaf-with-head');
const { getSelectedParams } = next('client/components/router-reducer/compute-changed-path');
const LayoutRouter = next('client/components/layout-router').default;
const RenderFromTemplateContext = next('client/components/render-from-template-context').default;
const routerContext = next('shared/lib/app-router-context.shared-runtime');
const hooksContext = next('shared/lib/hooks-client-context.shared-runtime');

const V3 = path.join(process.cwd(), 'src/app/(v3)');
const HOME = '/';
const CARD = '/services/2291?from=home';

const RINA = {
  contact: { id: 4021, fullName: 'Rina Torres', campusId: 1 },
  rolesMap: {},
  access: { runsheetCampuses: ['MNL'] },
} as unknown as AuthUser;
let confirmed: boolean;

const never = new Promise<never>(() => undefined);
/** The addresses whose page has its answer. Any other page is still being read. */
const answered = new Set<string>();
/** The pages the server started to render. */
const pagesRead: string[] = [];

function pageAt(address: string): ComponentType {
  return function Page() {
    return answered.has(address) ? <p>{`The page of ${address}`}</p> : use(never);
  };
}

/** The (v3) layout, with its gate already passed. */
function Shell({ children }: { children: ReactNode }) {
  return (
    <AppShell user={{ name: 'Rina Torres', initials: 'RT', campus: 'Manila' }} confirmed={confirmed ? { ...toConfirmedPerson(RINA)!, accessStamp: viewerStamp(RINA)! } : null}>
      <OfflineSupport personId={confirmed ? 4021 : null} />
      <HomeStage>{children}</HomeStage>
    </AppShell>
  );
}

type LoaderTree = [string, Record<string, LoaderTree>, Record<string, [() => Promise<unknown>, string]>];

/** Next's loader tree for an address, from the files on disk: route groups count as segments, as in Next. */
function loaderTree(address: string): LoaderTree {
  const find = (dir: string, parts: string[]): LoaderTree | null => {
    const modules: LoaderTree[2] = {};
    for (const kind of ['layout', 'loading']) {
      const file = path.join(dir, `${kind}.tsx`);
      if (fs.existsSync(file)) modules[kind] = [async () => (dir === V3 && kind === 'layout' ? { default: Shell } : jest.requireActual(file)), file];
    }
    let child: LoaderTree | null = null;
    if (parts.length === 0 && fs.existsSync(path.join(dir, 'page.tsx'))) {
      const load = async () => {
        pagesRead.push(address);
        return { default: pageAt(address) };
      };
      child = ['__PAGE__', {}, { page: [load, path.join(dir, 'page.tsx')] }];
    }
    for (const entry of child ? [] : fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const group = entry.name.startsWith('(');
      if (!group && entry.name !== parts[0] && !(entry.name.startsWith('[') && parts.length > 0)) continue;
      child = find(path.join(dir, entry.name), group ? parts : parts.slice(1));
      if (child) break;
    }
    return child && [path.basename(dir), { children: child }, modules];
  };
  const tree = find(V3, address.split('?')[0].split('/').filter(Boolean));
  if (!tree) throw new Error(`no page for ${address}`);
  return ['', { children: tree }, {}];
}

const Through = ({ children }: { children?: ReactNode }) => <>{children}</>;

/** The server's answer for an address: with `prefetch`, what a link in view asks for. */
async function serverAnswer(address: string, from: unknown, prefetch = false) {
  const url = new URL(address, 'https://runsheet.example.test');
  const id = /^\/services\/(\d+)/.exec(url.pathname)?.[1];
  const param = (segment: string) => (segment === '[channelId]' ? { param: 'channelId', value: id, type: 'd', treeSegment: ['channelId', id, 'd'] } : null);
  const query = Object.fromEntries(url.searchParams);
  const flight = await walkTreeWithFlightRouterState({
    loaderTreeToFilter: loaderTree(address),
    parentParams: {},
    flightRouterState: from,
    rscHead: [null, null],
    injectedCSS: new Set(),
    injectedJS: new Set(),
    injectedFontPreloadTags: new Set(),
    rootLayoutIncluded: false,
    getViewportReady: async () => undefined,
    getMetadataReady: async () => undefined,
    preloadCallbacks: [],
    StreamingMetadataOutlet: null,
    ctx: {
      renderOpts: { experimental: {} },
      workStore: { isStaticGeneration: false },
      clientReferenceManifest: { entryCSSFiles: {}, entryJSFiles: {} },
      parsedRequestHeaders: {},
      pagePath: address,
      assetPrefix: '',
      isPrefetch: prefetch,
      query,
      getDynamicParamFromSegment: param,
      componentMod: {
        HTTPAccessFallbackBoundary: Through,
        LayoutRouter,
        RenderFromTemplateContext,
        // Holds the page's metadata only.
        OutletBoundary: () => null,
        createServerSearchParamsForServerPage: (given: unknown) => Promise.resolve(given),
        createServerParamsForServerSegment: (given: unknown) => Promise.resolve(given),
        serverHooks: { DynamicServerError: Error },
      },
    },
  });
  // The root's path comes without the leading parts that Next's client adds back.
  const flightData = normalizeFlightData(flight.map((part: unknown[]) => part.slice(1)));
  return { flightData, canonicalUrl: undefined, couldBeIntercepted: false, prerendered: false, postponed: false, staleTime: -1 };
}

let state: any;
let show: (next: any) => void;

function App({ initial }: { initial: any }) {
  const [current, setCurrent] = useState(initial);
  show = setCurrent;
  const { tree, cache, canonicalUrl } = current;
  const url = new URL(canonicalUrl, 'https://runsheet.example.test');
  const router = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn(), prefetch: jest.fn(), back: jest.fn(), forward: jest.fn() };
  return (
    <hooksContext.PathParamsContext.Provider value={getSelectedParams(tree)}>
      <hooksContext.PathnameContext.Provider value={url.pathname}>
        <hooksContext.SearchParamsContext.Provider value={url.searchParams}>
          <routerContext.GlobalLayoutRouterContext.Provider value={{ tree, focusAndScrollRef: current.focusAndScrollRef, nextUrl: null }}>
            <routerContext.AppRouterContext.Provider value={router}>
              <routerContext.LayoutRouterContext.Provider value={{ parentTree: tree, parentCacheNode: cache, parentSegmentPath: null, url: canonicalUrl }}>
                {cache.rsc}
              </routerContext.LayoutRouterContext.Provider>
            </routerContext.AppRouterContext.Provider>
          </routerContext.GlobalLayoutRouterContext.Provider>
        </hooksContext.SearchParamsContext.Provider>
      </hooksContext.PathnameContext.Provider>
    </hooksContext.PathParamsContext.Provider>
  );
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** The app open at an address whose page is there. */
async function openAt(address: string) {
  answered.add(address);
  const tree = createFlightRouterStateFromLoaderTree(loaderTree(address), (segment: string) => {
    const id = address.match(/\d+/)?.[0];
    return segment === '[channelId]' ? { param: 'channelId', value: id, type: 'd', treeSegment: ['channelId', id, 'd'] } : null;
  }, {});
  const [{ seedData, head }] = (await serverAnswer(address, undefined)).flightData;
  const cache = { lazyData: null, rsc: seedData[1], prefetchRsc: null, head: null, prefetchHead: null, loading: seedData[3], parallelRoutes: new Map(), navigatedAt: 0 };
  fillLazyItemsTillLeafWithHead(0, cache, undefined, tree, seedData, head, undefined);
  state = {
    tree,
    cache,
    prefetchCache: new Map(),
    pushRef: { pendingPush: false, mpaNavigation: false, preserveCustomHistoryState: false },
    focusAndScrollRef: { apply: false, onlyHashChange: false, hashFragment: null, segmentPaths: [] },
    canonicalUrl: address,
    nextUrl: null,
  };
  window.history.replaceState(null, '', address);
  render(<App initial={state} />);
  await settle();
  expect(screen.getByText(`The page of ${address}`)).toBeInTheDocument();
  pagesRead.length = 0;
}

const at = (address: string) => new URL(address, window.location.origin);

/** A link comes into view. */
async function inView(address: string) {
  prefetchReducer(state, { url: at(address), kind: 'auto' });
  await settle();
}

/** A press on a link. */
async function tap(address: string) {
  const moved = navigateReducer(state, { url: at(address), isExternalUrl: false, navigateType: 'push', shouldScroll: true, allowAliasing: true });
  void Promise.resolve(moved).then((to) => {
    state = to;
    window.history.replaceState(null, '', address);
    startTransition(() => show(to));
  });
  await settle();
}

/** The network: a link in view is answered at once, and anything else waits for `answer`, as while Rock is read. */
let answer: () => Promise<void>;
beforeEach(() => {
  mockStore = new OfflineStore(createMemoryArea());
  confirmed = true;
  answered.clear();
  pagesRead.length = 0;
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.scrollTo = jest.fn();
  Element.prototype.scrollIntoView = jest.fn();
  global.fetch = jest.fn(async () => ({ ok: false, json: async () => null })) as unknown as typeof fetch;
  answer = async () => undefined;
  mockServer.mockReset().mockImplementation((url: URL, { flightRouterState, prefetchKind }: { flightRouterState: unknown; prefetchKind?: string }) => {
    const asked = url.pathname + url.search;
    if (prefetchKind === 'auto') return serverAnswer(asked, flightRouterState, true);
    return new Promise((resolve) => {
      answer = async () => {
        resolve(await serverAnswer(asked, flightRouterState));
        await settle();
      };
    });
  });
});

/** A copy on the device, as an earlier open of this runsheet left it. */
async function keep(channelId = 2291) {
  await mockStore.ensureIdentity(4021);
  const plan = { ...fixturePlan({ canEdit: true, entitled: true, channelId, name: 'MNL Sunday Service // December 13, 2026 // 9AM' }), loadedAt: '2026-12-12T22:41:00.000Z' };
  await mockStore.savePlan(
    { personId: 4021, campus: 'MNL' },
    { channelId, plan, title: 'Sunday Service', sub: '', songs: {}, confirmedAt: plan.loadedAt, stamp: viewerStamp(RINA)! },
  );
}

/** The grey shapes on screen, by what they say to a screen reader. */
const shapes = () => ['Loading services', 'Loading home', 'Loading roster', 'Loading the runsheet'].filter((text) => screen.queryAllByText(text).some((node) => !node.closest('[style*="display: none"]')));

describe('a tap on a Home card', () => {
  it('shows the shapes of the runsheet, not of the Services list or Home', async () => {
    await openAt(HOME);
    await inView(CARD);
    await tap(CARD);
    expect(shapes()).toEqual(['Loading the runsheet']);
    expect(screen.queryByText('The page of /')).not.toBeInTheDocument();
  });

  it('shows them too while a preload of that runsheet has no answer yet', async () => {
    await openAt(HOME);
    await inView(CARD);
    const loading = preload(CARD, (href) => prefetchReducer(state, { url: at(href), kind: 'full' }), 'rina', () => true);
    const answerPreload = answer;
    await tap(CARD);
    expect(shapes()).toEqual(['Loading the runsheet']);
    expect(screen.queryByText('The page of /')).not.toBeInTheDocument();
    await answerPreload();
    await loading;
  });

  it('shows the copy kept on the device at once', async () => {
    await keep();
    await openAt(HOME);
    await inView(CARD);
    await tap(CARD);
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    expect(shapes()).toEqual(['Loading the runsheet']);
  });

  it('reads and shows no copy while nobody is confirmed', async () => {
    await keep();
    confirmed = false;
    const read = jest.spyOn(mockStore, 'readAs');
    await openAt(HOME);
    await inView(CARD);
    await tap(CARD);
    expect(read).not.toHaveBeenCalled();
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
    expect(shapes()).toEqual(['Loading the runsheet']);
  });

  it('shows the same when the Services list had already asked for that runsheet', async () => {
    await keep();
    await openAt('/services');
    await inView('/services/2291');
    const { prefetchCache } = state;
    document.body.innerHTML = '';
    await openAt(HOME);
    state.prefetchCache = prefetchCache;
    await inView(CARD);
    await tap(CARD);
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    expect(shapes()).toEqual(['Loading the runsheet']);
  });

  it('stays on Home while nothing has been prefetched, then shows the copy as soon as the server starts to answer', async () => {
    await keep();
    await openAt(HOME);
    await tap(CARD);
    expect(screen.getByText('The page of /')).toBeInTheDocument();
    expect(shapes()).toEqual([]);
    // The first part of the answer: the runsheet itself is still being read.
    await answer();
    expect(screen.queryByText('The page of /')).not.toBeInTheDocument();
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    expect(shapes()).toEqual(['Loading the runsheet']);
  });
});

describe('a runsheet link in view', () => {
  it('starts no page on the server and nothing on the device', async () => {
    await keep();
    await openAt(HOME);
    const read = jest.spyOn(mockStore, 'readAs');
    const saved = jest.spyOn(mockStore, 'savePlan');
    await inView(CARD);
    expect(mockServer).toHaveBeenCalledTimes(1);
    expect(pagesRead).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    expect(saved).not.toHaveBeenCalled();
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
  });
});

describe('the other ways in', () => {
  it.each([HOME, '/services/2291'])('shows the shapes of the Services list when its tab is tapped at %s', async (from) => {
    await openAt(from);
    await inView('/services');
    await tap('/services');
    expect(shapes()).toEqual(['Loading services']);
  });

  it.each(['/services', '/roster'])('shows the shapes of the runsheet when its link is tapped at %s', async (from) => {
    await openAt(from);
    await inView('/services/2291');
    await tap('/services/2291');
    expect(shapes()).toEqual(['Loading the runsheet']);
  });

  it('starts afresh from one runsheet to another, as the links of compare do', async () => {
    await keep(3302);
    await openAt('/services/2291');
    await inView('/services/3302');
    await tap('/services/3302');
    expect(screen.queryByText('The page of /services/2291')).not.toBeInTheDocument();
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    expect(shapes()).toEqual(['Loading the runsheet']);
  });
});
