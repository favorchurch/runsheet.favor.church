/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { act, fireEvent, render, screen, within, type RenderResult } from '@testing-library/react';
import { startTransition, use, useLayoutEffect, useState, type ComponentType, type ReactNode } from 'react';
import type { HomeDay } from '@/lib/v3/home/nextServiceDay';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { DEVICE_TURN_KEY } from '@/v3/offline/deviceTurn';
import { OfflineSupport } from '@/v3/offline/OfflineSupport';
import { saveTabService } from '@/v3/offline/savedCopies';
import { OfflineStore, createMemoryArea, type KeyValueArea } from '@/v3/offline/store';
import { AppShell } from '@/v3/shell/AppShell';
import { newLoadForTests, resetReadAccessForTests } from '@/v3/shell/readAccess';
import { SignInScreen, type SignInState } from '@/v3/signin/SignInScreen';
import { toConfirmedPerson } from '@/v3/shell/confirmedPerson';
import { COMPARE_RETURN_STORE } from '@/v3/workspace/compareReturn';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { AuthUser } from '@/types/AuthUser';
import { AccessGate } from '../../AccessGate';
import { HomeArrival } from '../../home/HomeArrival';
import { HomeStage } from '../../home/HomeStage';
import { RunsheetArrived } from '../RunsheetStage';
import { preload } from '../../home/preload/preloads';

/*
 * What a tap shows before the server has answered (issue 644), when that answer breaks off, and which
 * remembered reads are refused (issue 647). Next itself decides that from where the layout
 * and loading files are, so this runs the installed Next: its server walk over the files in src/app/(v3), its
 * router's prefetch store and navigation, and its layout router. Only the network, the pages and the shell's
 * gate are stood in for. The tests that name a wrong shape fail when the files are where they were in 2.18.0.
 */
let mockStore: OfflineStore;
let mockArea: KeyValueArea;
const mockServer = jest.fn();
jest.mock('next/dist/client/components/router-reducer/fetch-server-response', () => ({
  fetchServerResponse: (...args: unknown[]) => mockServer(...args),
}));
// Next's own dispatch goes to a queue that only its app root starts: the one action used here is given to its reducer.
const mockDispatch = jest.fn();
jest.mock('next/dist/client/components/use-action-queue', () => ({
  ...jest.requireActual('next/dist/client/components/use-action-queue'),
  dispatchAppRouterAction: (action: unknown) => mockDispatch(action),
}));
// Only server actions use it here: their answer comes as it is.
jest.mock('react-server-dom-webpack/client', () => ({
  createTemporaryReferenceSet: () => undefined,
  encodeReply: async () => '',
  createFromFetch: async (response: Promise<{ answer: unknown }>) => (await response).answer,
}), { virtual: true });
const mockLoad = jest.fn();
jest.mock('@/v3/shell/loadAgain', () => ({ loadAgain: () => mockLoad() }));
jest.mock('next/dist/client/components/app-router-instance', () => ({ getCurrentAppRouterState: () => state }));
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
const { createMutableActionQueue } = next('client/components/app-router-instance');
const { prefetchReducer } = next('client/components/router-reducer/reducers/prefetch-reducer');
const { restoreReducer } = next('client/components/router-reducer/reducers/restore-reducer');
const { serverPatchReducer } = next('client/components/router-reducer/reducers/server-patch-reducer');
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
const BEA = { ...RINA, contact: { id: 5150, fullName: 'Bea Cruz', campusId: 1 } } as unknown as AuthUser;
/** Rina with other access: the pages say so in the name. */
const CHANGED = { ...RINA, contact: { id: 4021, fullName: 'Rina with less', campusId: 1 }, access: { runsheetCampuses: [] } } as unknown as AuthUser;
let confirmed: boolean;
/** Who the gate let in when the layout was read. */
let loadedBy: AuthUser;
/** One read of the layout: a load and a refresh read it, a tap does not. */
interface LayoutRead {
  by: AuthUser;
  readAt: string;
}
let layoutRead: LayoutRead;
/** The server's clock, a second later at each read, unless a test says when a read was made. */
let clock = Date.parse('2026-12-12T22:00:00.000Z');
let madeAt: string | null = null;
const readTime = () => madeAt ?? new Date((clock += 1000)).toISOString();
/** What /signin says. */
let signInState: SignInState = 'signedOut';
/** Whose session the pages are read with, once a test has one. The runsheets and lists then say whose they are. */
let session: AuthUser | null;

const never = new Promise<never>(() => undefined);
/** The addresses whose page has its answer. Any other page is still being read. */
const answered = new Set<string>();
/** The body of an answer that is still coming in, by address. Its rejection is what a dropped connection gives. */
const bodies = new Map<string, Promise<never>>();
/** The pages the server started to render. */
const pagesRead: string[] = [];

function pageAt(address: string): ComponentType {
  if (address === '/signin') {
    return function Page() {
      return <SignInScreen state={signInState} />;
    };
  }
  if (session) {
    // Fixed when the server reads the page, as its props are: the router's memory gives back the same.
    const read = { stamp: viewerStamp(session), readAt: readTime() };
    const Gate = /^\/(runsheet|services\/)/.test(address) ? RunsheetArrived : AccessGate;
    if (address === HOME) {
      const day: HomeDay = { state: 'ready', date: '2026-12-20', heading: `${session.contact!.fullName} at /`, meta: [], cards: [] };
      return function Page() {
        return <HomeArrival day={day} campus="MNL" {...read} />;
      };
    }
    const page = <p>{`${session.contact!.fullName} at ${address}`}</p>;
    return function Page() {
      return <Gate {...read}>{page}</Gate>;
    };
  }
  return function Page() {
    if (!answered.has(address)) return use(bodies.get(address) ?? never);
    const page = <p>{`The page of ${address}`}</p>;
    return bodies.has(address) ? <RunsheetArrived stamp={viewerStamp(RINA)}>{page}</RunsheetArrived> : page;
  };
}

/** The (v3) layout, with its gate already passed. Its read comes with the params, fixed as its props are. */
function Shell({ children, params }: { children: ReactNode; params?: { layoutRead: LayoutRead } }) {
  const { by, readAt } = params!.layoutRead;
  return (
    <AppShell user={{ name: by.contact!.fullName!, initials: 'RT', campus: 'Manila' }} readAt={readAt} confirmed={confirmed ? { ...toConfirmedPerson(by)!, accessStamp: viewerStamp(by)! } : null}>
      <OfflineSupport personId={confirmed ? by.contact!.id : null} />
      <HomeStage>{children}</HomeStage>
    </AppShell>
  );
}

function readLayout() {
  layoutRead = { by: loadedBy, readAt: readTime() };
  return { default: Shell };
}

type LoaderTree = [string, Record<string, LoaderTree>, Record<string, [() => Promise<unknown>, string]>];

const Through = ({ children }: { children?: ReactNode }) => <>{children}</>;

/** The root layout, which every page shares: without it Next would load a page outside (v3) as a new document. */
const ROOT: LoaderTree[2] = { layout: [async () => ({ default: Through }), 'layout.tsx'] };

/** Next's loader tree for an address, from the files on disk: route groups count as segments, as in Next. */
function loaderTree(address: string): LoaderTree {
  const find = (dir: string, parts: string[]): LoaderTree | null => {
    const modules: LoaderTree[2] = {};
    for (const kind of ['layout', 'loading', 'error']) {
      const file = path.join(dir, `${kind}.tsx`);
      if (fs.existsSync(file)) modules[kind] = [async () => (dir === V3 && kind === 'layout' ? readLayout() : jest.requireActual(file)), file];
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
  // The page outside (v3).
  if (address === '/signin') {
    const page: LoaderTree = ['__PAGE__', {}, { page: [async () => ({ default: pageAt(address) }), address] }];
    return ['', { children: [address.slice(1), { children: page }, {}] }, ROOT];
  }
  const tree = find(V3, address.split('?')[0].split('/').filter(Boolean));
  if (!tree) throw new Error(`no page for ${address}`);
  return ['', { children: tree }, ROOT];
}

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
        createServerParamsForServerSegment: (given: unknown) => Object.assign(Promise.resolve(given), { layoutRead }),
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
const mockRefresh = jest.fn();

function App({ initial }: { initial: any }) {
  const [held, setCurrent] = useState(initial);
  const current = typeof held.then === 'function' ? use(held as Promise<any>) : held;
  show = setCurrent;
  useLayoutEffect(() => void commits.push(document.body.textContent ?? ''));
  // As Next's own state: a refresh is a promise until the server answers.
  if (current.refreshed) use(current.refreshed);
  const { tree, cache, canonicalUrl } = current;
  const url = new URL(canonicalUrl, 'https://runsheet.example.test');
  const router = { push: jest.fn(), replace: jest.fn(), refresh: mockRefresh, prefetch: jest.fn(), back: jest.fn(), forward: jest.fn() };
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

/** What is in the document each time the router's state is committed, before the browser may paint it. */
const commits: string[] = [];

/** The router's state for an address read as a whole, as a load or a refresh does. */
async function loadedAt(address: string) {
  const tree = createFlightRouterStateFromLoaderTree(loaderTree(address), (segment: string) => {
    const id = address.match(/\d+/)?.[0];
    return segment === '[channelId]' ? { param: 'channelId', value: id, type: 'd', treeSegment: ['channelId', id, 'd'] } : null;
  }, {});
  const [{ seedData, head }] = (await serverAnswer(address, undefined)).flightData;
  const cache = { lazyData: null, rsc: seedData[1], prefetchRsc: null, head: null, prefetchHead: null, loading: seedData[3], parallelRoutes: new Map(), navigatedAt: 0 };
  fillLazyItemsTillLeafWithHead(0, cache, undefined, tree, seedData, head, undefined);
  return {
    tree,
    cache,
    prefetchCache: new Map(),
    pushRef: { pendingPush: false, mpaNavigation: false, preserveCustomHistoryState: false },
    focusAndScrollRef: { apply: false, onlyHashChange: false, hashFragment: null, segmentPaths: [] },
    canonicalUrl: address,
    nextUrl: null,
  };
}

/** The app open at an address whose page is there. */
let view: RenderResult;
async function openAt(address: string) {
  answered.add(address);
  state = await loadedAt(address);
  window.history.replaceState(null, '', address);
  view = render(<App initial={state} />);
  await settle();
  expect(screen.getByText(session ? `${session.contact!.fullName} at ${address}` : `The page of ${address}`)).toBeInTheDocument();
  pagesRead.length = 0;
}

/** The document is left and the address is loaded by whoever is signed in now. */
async function loadedAgain(address: string, user: AuthUser) {
  view.unmount();
  newLoadForTests();
  session = loadedBy = user;
  commits.length = 0;
  await openAt(address);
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
  resetReadAccessForTests();
  mockArea = createMemoryArea();
  mockStore = new OfflineStore(mockArea);
  confirmed = true;
  loadedBy = RINA;
  session = null;
  answered.clear();
  bodies.clear();
  mockRefresh.mockReset();
  mockLoad.mockReset();
  madeAt = null;
  mockDispatch.mockReset().mockImplementation((action: { type: string }) => {
    expect(action.type).toBe('server-patch');
    state = serverPatchReducer(state, action);
    show(state);
  });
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

describe('an answer that breaks off on its way (issue 647)', () => {
  /** 9:47 on the day of the copy's service, while it runs. */
  const DURING = new Date('2026-12-13T01:47:00.000Z');
  const BEFORE = new Date('2026-12-12T23:00:00.000Z');
  beforeEach(() => {
    jest.useFakeTimers({
      now: BEFORE,
      doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
    });
    // React reports what an error screen caught.
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const connection = (online: boolean) => {
    jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
    act(() => void window.dispatchEvent(new Event(online ? 'online' : 'offline')));
  };
  const copy = () => screen.queryByText('Doors Open');
  const bar = () => document.querySelector<HTMLElement>('.v3-rs-note-bar')!;
  /** In an awaited act: React holds back what suspends in one that is not. */
  const tryAgain = async () => {
    await act(async () => void fireEvent.click(within(bar()).getByRole('button', { name: 'Try again' })));
    await settle();
  };
  /** The error screen on view: the stylesheet, which jsdom does not apply, hides it behind the copy. */
  const errorShown = () => screen.queryByText('This page could not be loaded.') !== null && document.querySelector('.v3-rs-next') === null;

  /** The runsheet asked for, with its copy up and the server's answer coming in. Returns how that breaks. */
  async function streaming(address: string) {
    await keep();
    await saveTabService({ personId: 4021, accessStamp: viewerStamp(RINA)! }, { channelId: 2291, timeZone: 'Asia/Manila' }, new Date(), mockStore);
    let reject!: (error: Error) => void;
    const body = new Promise<never>((_, fail) => (reject = fail));
    body.catch(() => undefined);
    bodies.set(address, body);
    await openAt(HOME);
    await inView(address);
    await tap(address);
    await answer();
    expect(copy()).toBeInTheDocument();
    return async (error: Error = new TypeError('network error')) => {
      reject(error);
      await settle();
    };
  }

  /** The server's answer to a refresh, held until released. */
  function refreshing(address: string) {
    let release!: () => void;
    const refreshed = new Promise<void>((resolve) => (release = resolve));
    mockRefresh.mockImplementation(() => startTransition(() => show({ ...state, refreshed })));
    return async () => {
      answered.add(address);
      release();
      await settle();
    };
  }

  async function expectFreshAfterTryAgain(address: string) {
    const arrive = refreshing(address);
    await tryAgain();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(copy()).toBeInTheDocument();
    expect(errorShown()).toBe(false);
    expect(bar()).toHaveTextContent('Getting the latest.');
    await arrive();
    expect(screen.getByText(`The page of ${address}`)).toBeInTheDocument();
    expect(copy()).not.toBeInTheDocument();
    expect(screen.queryByText('This page could not be loaded.')).not.toBeInTheDocument();
  }

  const entries = [
    ['a link', CARD],
    ['the Runsheet tab', '/runsheet'],
  ] as const;

  it.each(entries)('keeps the copy of %s offline, and gets the runsheet with Try again once online', async (_name, address) => {
    const breaks = await streaming(address);
    connection(false);
    await breaks();
    expect(copy()).toBeInTheDocument();
    expect(errorShown()).toBe(false);
    expect(bar()).toHaveTextContent('You are offline.');
    await tryAgain();
    expect(mockRefresh).not.toHaveBeenCalled();

    connection(true);
    expect(copy()).toBeInTheDocument();
    expect(errorShown()).toBe(false);
    expect(bar()).toHaveTextContent('Could not get the latest.');
    await expectFreshAfterTryAgain(address);
  });

  it.each(entries)('keeps the copy of a running service of %s, also while the device says it is online', async (_name, address) => {
    jest.setSystemTime(DURING);
    const breaks = await streaming(address);
    await breaks();
    expect(copy()).toBeInTheDocument();
    expect(errorShown()).toBe(false);
    expect(bar()).toHaveAttribute('data-running');
    await expectFreshAfterTryAgain(address);
  });

  it('keeps the open rows of the copy while it is tried again', async () => {
    const breaks = await streaming(CARD);
    connection(false);
    await breaks();
    connection(true);
    const row = copy()!.closest('button')!;
    fireEvent.click(row);
    // The refresh is answered, and the runsheet itself is still being read.
    bodies.set(CARD, never);
    mockRefresh.mockImplementation(() => startTransition(() => show({ ...state })));
    await tryAgain();
    expect(screen.queryByText('This page could not be loaded.')).not.toBeInTheDocument();
    expect(copy()!.closest('button')).toBe(row);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(bar()).toHaveTextContent('Getting the latest.');
  });

  it('brings the copy back when the device notices only afterwards that it is offline', async () => {
    const breaks = await streaming(CARD);
    await breaks();
    expect(errorShown()).toBe(true);
    expect(copy()).not.toBeInTheDocument();
    connection(false);
    expect(copy()).toBeInTheDocument();
    expect(bar()).toHaveTextContent('You are offline.');
  });

  it.each(entries)('shows the usual error of %s when the server threw, whatever runs and also offline', async (_name, address) => {
    jest.setSystemTime(DURING);
    const breaks = await streaming(address);
    await breaks(Object.assign(new Error('An error occurred in the Server Components render.'), { digest: '12345' }));
    expect(errorShown()).toBe(true);
    expect(screen.getByText('Error code 12345')).toBeInTheDocument();
    expect(copy()).not.toBeInTheDocument();
    connection(false);
    expect(copy()).not.toBeInTheDocument();
    expect(errorShown()).toBe(true);
  });

  it('leaves the Services list with the usual error', async () => {
    let reject!: (error: Error) => void;
    const body = new Promise<never>((_, fail) => (reject = fail));
    body.catch(() => undefined);
    bodies.set('/services', body);
    await openAt(HOME);
    await inView('/services');
    await tap('/services');
    await answer();
    connection(false);
    reject(new TypeError('network error'));
    await settle();
    expect(errorShown()).toBe(true);
  });
});

describe('a remembered read is checked against the newest one (issue 647)', () => {
  beforeEach(() => {
    session = RINA;
  });
  afterEach(() => void jest.restoreAllMocks());

  /** The page left with a tap, for Back. */
  const here = () => ({ tree: state.tree, address: state.canonicalUrl as string });
  async function back(to: ReturnType<typeof here>) {
    commits.length = 0;
    state = restoreReducer(state, { url: at(to.address), tree: to.tree });
    window.history.replaceState(null, '', to.address);
    act(() => show(state));
    await settle();
  }
  const go = async (address: string) => {
    await inView(address);
    await tap(address);
    await answer();
  };

  const PAGES = [
    ['a runsheet', '/services/2291', '/services', 'Loading the runsheet'],
    ['the Runsheet tab', '/runsheet', '/services', 'Loading the runsheet'],
    ['the Services list', '/services', '/roster', 'Loading services'],
    ['the Roster', '/roster', '/services', 'Loading roster'],
  ] as const;

  it.each(PAGES)('refuses %s with another stamp, asks once, and shows the answer', async (_name, address, next, loading) => {
    await openAt(address);
    const left = here();
    session = CHANGED;
    await go(next);
    expect(screen.getByText(`Rina with less at ${next}`)).toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();

    await back(left);
    expect(commits.length).toBeGreaterThan(0);
    expect(commits.filter((text) => text.includes('Rina Torres at'))).toEqual([]);
    expect(shapes()).toEqual([loading]);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    // From the router's memory: the server was not asked for the page.
    expect(pagesRead).toEqual([next]);

    loadedBy = CHANGED;
    state = await loadedAt(address);
    act(() => show(state));
    await settle();
    expect(screen.getByText(`Rina with less at ${address}`)).toBeInTheDocument();
    expect(shapes()).toEqual([]);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it.each(PAGES)('waits for a connection before it asks again for %s', async (_name, address, next, loading) => {
    await openAt(address);
    const left = here();
    session = CHANGED;
    await go(next);
    const online = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    await back(left);
    expect(shapes()).toEqual([loading]);
    expect(mockRefresh).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event('online')));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a runsheet', '/services/2291', '/services'],
    ['the Runsheet tab', '/runsheet', '/roster'],
    ['the Services list', '/services', HOME],
    ['the Roster', '/roster', '/runsheet'],
    ['the Roster', '/roster', '/services/2291'],
  ])('ends the document of %s (%s) when a tap to %s brings a page read for another person, and loads the app once', async (_name, address, next) => {
    await openAt(address);
    commits.length = 0;
    session = BEA;
    await go(next);
    // The shell still named Rina: neither the name nor Bea's page is drawn with the other.
    expect(commits.filter((text) => text.includes('Bea Cruz') && text.includes('Rina Torres'))).toEqual([]);
    expect(document.body.textContent).not.toMatch(/Rina Torres|Bea Cruz/);
    expect(mockLoad).toHaveBeenCalledTimes(1);
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it.each(PAGES)('shows %s at once for the same person, and asks for nothing', async (_name, address, next) => {
    await openAt(address);
    const left = here();
    await go(next);
    await back(left);
    expect(screen.getByText(`Rina Torres at ${address}`)).toBeInTheDocument();
    expect(shapes()).toEqual([]);
    expect(pagesRead).toEqual([next]);
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  const LEFT_PAGES = [['Home', HOME, '/services', 'Loading home'], ...PAGES] as const;
  const whose = (user: AuthUser, address: string) => `${user.contact!.fullName} at ${address}`;
  /** A refresh answered: the layout and the page are read again, for whoever the server was asked by. */
  async function refreshed(address: string, user: AuthUser) {
    session = loadedBy = user;
    state = await loadedAt(address);
    // As Next shows an answer: whole, in one commit.
    await act(async () => startTransition(() => show(state)));
    await settle();
  }
  const names = () => commits.filter((text) => /(Rina Torres|Bea Cruz)/.test(text));

  describe.each(['signedOut', 'ineligible', 'failed'] as const)('once access has ended (%s)', (says) => {
    beforeEach(() => {
      signInState = says;
    });

    /** A page of Rina's, a tap that ends on /signin, and Back. */
    async function leaveAndBack(address: string, next: string) {
      await openAt(address);
      await go(next);
      const left = here();
      await go('/signin');
      expect(screen.queryByText(whose(RINA, next))).not.toBeInTheDocument();
      expect(mockLoad).not.toHaveBeenCalled();
      const claims = jest.spyOn(mockStore, 'ensureIdentity');
      await back(left);
      expect(commits.length).toBeGreaterThan(0);
      // Not the page, and not whose it was in the rail either.
      expect(names()).toEqual([]);
      expect(claims).not.toHaveBeenCalled();
      claims.mockRestore();
    }

    it.each(LEFT_PAGES)('mounts no %s read before, loads the app once, and shows the page of that load', async (_name, address, next, loading) => {
      await leaveAndBack(next, address);
      expect(shapes()).toEqual([loading]);
      expect(mockLoad).toHaveBeenCalledTimes(1);
      expect(mockRefresh).not.toHaveBeenCalled();
      await loadedAgain(address, BEA);
      expect(names().filter((text) => text.includes('Rina Torres'))).toEqual([]);
      expect(shapes()).toEqual([]);
      expect(await mockStore.currentPersonId()).toBe(5150);
      expect(mockLoad).toHaveBeenCalledTimes(1);
    });

    it.each(LEFT_PAGES)('shows %s to the same person after that load, and the next pages at once', async (_name, address, next) => {
      await leaveAndBack(next, address);
      await loadedAgain(address, RINA);
      const left = here();
      await go(next);
      expect(screen.getByText(whose(RINA, next))).toBeInTheDocument();
      await back(left);
      expect(screen.getByText(whose(RINA, address))).toBeInTheDocument();
      expect(commits.length).toBeGreaterThan(0);
      expect(commits.filter((text) => /Loading/.test(text))).toEqual([]);
      expect(mockLoad).toHaveBeenCalledTimes(1);
      expect(mockRefresh).not.toHaveBeenCalled();
    });

    it('loads again each time the sign-in page was between, so that nobody is left on the shapes', async () => {
      await leaveAndBack('/services', '/roster');
      await loadedAgain('/roster', RINA);
      const left = here();
      await go('/signin');
      await back(left);
      expect(names()).toEqual([]);
      expect(mockLoad).toHaveBeenCalledTimes(2);
    });
  });

  it('takes no page of a tap once access has ended, and loads the app at the new address', async () => {
    await openAt('/services');
    const left = here();
    await go('/signin');
    await back(left);
    session = loadedBy = BEA;
    commits.length = 0;
    await go('/roster');
    expect(names()).toEqual([]);
    expect(shapes()).toEqual(['Loading roster']);
    expect(mockLoad).toHaveBeenCalledTimes(2);
  });

  it.each(LEFT_PAGES)('mounts no %s that a page outside the app leads to once access has ended', async (_name, address, _next, loading) => {
    await openAt('/services');
    await go('/signin');
    session = loadedBy = BEA;
    commits.length = 0;
    await tap(address);
    await answer();
    expect(names()).toEqual([]);
    expect(shapes()).toEqual([loading]);
    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  it('waits for a connection before it loads the app once access has ended', async () => {
    await openAt('/services');
    const left = here();
    await go('/signin');
    const online = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    await back(left);
    expect(shapes()).toEqual(['Loading services']);
    expect(mockLoad).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event('online')));
    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  describe('when the turn of the device is another one', () => {
    /** What another tab of this browser writes: jsdom has one window. The turn is an old one, so nothing waits for it. */
    const turn = (n = 1) => window.localStorage.setItem(DEVICE_TURN_KEY, `${(1000 + n).toString(36)}-x`);
    const events = {
      'tells this tab': () => window.dispatchEvent(new StorageEvent('storage', { key: DEVICE_TURN_KEY })),
      'is noticed when the window gets the focus': () => window.dispatchEvent(new Event('focus')),
      'is noticed when the tab is shown': () => document.dispatchEvent(new Event('visibilitychange')),
      'is noticed when the browser brings the document back': () => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })),
    };
    const fire = async (event: () => unknown) => {
      act(() => void event());
      // Before anything else runs: the next paint has no old page.
      const drawn = document.body.textContent;
      await settle();
      return drawn;
    };
    const visibility = (value: string) => jest.spyOn(document, 'visibilityState', 'get').mockReturnValue(value as DocumentVisibilityState);

    it.each(LEFT_PAGES)('mounts no remembered %s, loads the app once, and stays with the page of that load', async (_name, address, next, loading) => {
      await openAt(address);
      const left = here();
      await go(next);
      turn();
      commits.length = 0;
      expect(await fire(() => window.dispatchEvent(new PopStateEvent('popstate')))).not.toContain('Rina Torres');
      mockLoad.mockClear();
      await back(left);
      expect(commits.length).toBeGreaterThan(0);
      expect(names()).toEqual([]);
      expect(shapes()).toEqual([loading]);
      expect(mockLoad).toHaveBeenCalledTimes(1);
      await loadedAgain(address, BEA);
      for (const event of Object.values(events)) await fire(event);
      expect(screen.getByText(whose(BEA, address))).toBeInTheDocument();
      expect(names().filter((text) => text.includes('Rina Torres'))).toEqual([]);
      expect(mockLoad).toHaveBeenCalledTimes(1);
      expect(mockRefresh).not.toHaveBeenCalled();
    });

    describe.each(Object.entries(events))('it %s', (_how, event) => {
      it.each(LEFT_PAGES)('takes %s off the screen at once and loads the app once', async (_name, address, _next, loading) => {
        await openAt(address);
        turn();
        expect(await fire(event)).not.toContain('Rina Torres');
        expect(shapes()).toEqual([loading]);
        expect(screen.getAllByText('Signing in').length).toBeGreaterThan(0);
        for (const again of Object.values(events)) await fire(again);
        expect(mockLoad).toHaveBeenCalledTimes(1);
      });
    });

    it('loads nothing in a hidden tab, and once when it is looked at', async () => {
      await openAt('/services');
      visibility('hidden');
      turn();
      expect(await fire(events['tells this tab'])).not.toContain('Rina Torres');
      expect(mockLoad).not.toHaveBeenCalled();
      visibility('visible');
      await fire(events['is noticed when the tab is shown']);
      expect(mockLoad).toHaveBeenCalledTimes(1);
    });

    it.each(LEFT_PAGES)('takes no answer for %s any more, whoever it is for and through any number of turns', async (_name, address, _next, loading) => {
      await openAt(address);
      for (const n of [1, 2]) {
        turn(n);
        await fire(events['tells this tab']);
      }
      commits.length = 0;
      for (const user of [RINA, BEA, RINA]) await refreshed(address, user);
      expect(commits.length).toBeGreaterThan(0);
      expect(names()).toEqual([]);
      expect(shapes()).toEqual([loading]);
      expect(mockLoad).toHaveBeenCalledTimes(1);
      expect(mockRefresh).not.toHaveBeenCalled();
    });

    it.each(LEFT_PAGES)('refuses the answer for %s in the render that takes it, when no event told of the turn yet', async (_name, address, _next, loading) => {
      await openAt(address);
      turn();
      commits.length = 0;
      await refreshed(address, RINA);
      expect(commits.length).toBeGreaterThan(0);
      expect(names()).toEqual([]);
      expect(shapes()).toEqual([loading]);
      expect(mockLoad).toHaveBeenCalledTimes(1);
    });

    it.each(LEFT_PAGES)('keeps nothing on the device after a sign-out, whatever comes for %s, until the load after it', async (_name, address) => {
      await openAt(address);
      expect(await mockStore.currentPersonId()).toBe(4021);
      await mockStore.clear(false);
      window.sessionStorage.setItem(COMPARE_RETURN_STORE, '{}');
      turn();
      await fire(events['tells this tab']);
      expect(window.sessionStorage.getItem(COMPARE_RETURN_STORE)).toBeNull();
      await refreshed(address, RINA);
      await saveTabService({ personId: 4021, accessStamp: viewerStamp(RINA)! }, { channelId: 2291, timeZone: 'Asia/Manila' }, new Date(), mockStore);
      await keep();
      expect(await mockArea.keys('meta')).toEqual([]);
      expect(await mockArea.keys('plans')).toEqual([]);
      await loadedAgain(address, RINA);
      expect(await mockStore.currentPersonId()).toBe(4021);
    });

    it.each(LEFT_PAGES)('leaves %s alone, and asks nothing, while it does not', async (_name, address) => {
      await openAt(address);
      for (const event of [...Object.values(events), () => window.dispatchEvent(new PopStateEvent('popstate'))]) await fire(event);
      expect(screen.getByText(whose(RINA, address))).toBeInTheDocument();
      expect(mockLoad).not.toHaveBeenCalled();
      expect(mockRefresh).not.toHaveBeenCalled();
      expect(mockServer).not.toHaveBeenCalled();
    });

    describe('that started after the load did', () => {
      /** By this device's clock: with a wrong one that can be hours ahead. */
      const ahead = () => window.localStorage.setItem(DEVICE_TURN_KEY, `${(Date.now() + 3_600_000).toString(36)}-x`);
      beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'performance', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] }));
      afterEach(() => void jest.useRealTimers());
      const load = async (address: string) => {
        answered.add(address);
        const done = loadedAt(address);
        await jest.advanceTimersByTimeAsync(20);
        state = await done;
        window.history.replaceState(null, '', address);
        commits.length = 0;
        view = render(<App initial={state} />);
        await act(async () => jest.advanceTimersByTimeAsync(20));
      };

      it.each(LEFT_PAGES)('ends the load of %s once, claims nothing, and takes the turn at the next load', async (_name, address, _next, loading) => {
        ahead();
        await load(address);
        expect(shapes()).toEqual([loading]);
        expect(await mockArea.keys('meta')).toEqual([]);
        expect(mockLoad).not.toHaveBeenCalled();
        await act(async () => jest.advanceTimersByTimeAsync(2_500));
        expect(mockLoad).toHaveBeenCalledTimes(1);
        view.unmount();
        newLoadForTests();
        await load(address);
        await act(async () => jest.advanceTimersByTimeAsync(10_000));
        expect(screen.getByText(whose(RINA, address))).toBeInTheDocument();
        expect(mockLoad).toHaveBeenCalledTimes(1);
      });

      it('takes the turn at once when the browser refuses to remember it, so that no load follows another', async () => {
        ahead();
        const set = Storage.prototype.setItem;
        jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, ...given) {
          if (this === window.sessionStorage) throw new Error('SecurityError');
          set.apply(this, given);
        });
        await load('/services');
        await act(async () => jest.advanceTimersByTimeAsync(10_000));
        expect(screen.getByText(whose(RINA, '/services'))).toBeInTheDocument();
        expect(mockLoad).not.toHaveBeenCalled();
      });
    });
  });

  describe('in the order of the router’s own queue', () => {
    /** Next's own queue of router actions, which drops a refresh when a navigation comes. */
    let queue: any;
    const dispatch = (action: object) => startTransition(() => queue.dispatch(action, (to: any) => show(to)));
    const refreshes = () => mockServer.mock.calls.filter(([, { flightRouterState }]) => flightRouterState[3] === 'refetch').length;
    /** Answers to refreshes, oldest first, each held until called. */
    let answers: ((fails?: boolean) => Promise<void>)[];
    beforeEach(() => {
      answers = [];
      const other = mockServer.getMockImplementation()!;
      mockServer.mockImplementation((url: URL, asked: any) => {
        if (asked.flightRouterState[3] !== 'refetch') return other(url, asked);
        return new Promise((resolve, reject) => {
          answers.push(async (fails) => {
            if (fails) reject(new Error('no answer'));
            else resolve(await serverAnswer(url.pathname + url.search, undefined));
            await settle();
          });
        });
      });
      mockRefresh.mockImplementation(() => dispatch({ type: 'refresh', origin: window.location.origin }));
      // Next makes one queue for a page load, so the tests share it.
      queue ??= createMutableActionQueue(null, null);
      queue.pending = queue.last = null;
    });

    async function tapSame(address: string) {
      await act(async () => {
        document.body.click();
        dispatch({ type: 'navigate', url: at(address), isExternalUrl: false, locationSearch: '', navigateType: 'push', shouldScroll: true, allowAliasing: true });
      });
      await settle();
      await answer();
    }

    /** /services brought up by Back and refused, with the refresh under way. */
    async function refused() {
      // Opened with a tap, so Next keeps its read and gives it to the next tap.
      await openAt('/roster');
      await go('/services');
      const left = here();
      session = loadedBy = CHANGED;
      await go('/runsheet');
      state = restoreReducer(state, { url: at(left.address), tree: left.tree });
      queue.state = state;
      window.history.replaceState(null, '', left.address);
      await act(async () => show(state));
      await settle();
      expect(shapes()).toEqual(['Loading services']);
      expect(refreshes()).toBe(1);
    }

    it('asks again, once for each tap on the same page that takes the place of the question', async () => {
      await refused();
      await tapSame('/services');
      expect(refreshes()).toBe(2);
      await tapSame('/services');
      expect(refreshes()).toBe(3);
      await answers[2]();
      expect(screen.getByText(whose(CHANGED, '/services'))).toBeInTheDocument();
      expect(shapes()).toEqual([]);
      expect(refreshes()).toBe(3);
    });

    it('does not ask again when the question only failed', async () => {
      await refused();
      await answers[0](true);
      await settle();
      expect(refreshes()).toBe(1);
      expect(shapes()).toEqual(['Loading services']);
    });

    /** A server action sent now, by whoever is signed in now. Its answer brings the layout and the page along. */
    async function sendAction(address: string, user: AuthUser, sentAt = readTime()) {
      let release!: (response: unknown) => void;
      jest.mocked(global.fetch).mockImplementationOnce(() => new Promise((resolve) => (release = resolve as never)));
      await act(async () => dispatch({ type: 'server-action', actionId: 'a'.repeat(42), actionArgs: [], resolve: jest.fn(), reject: jest.fn() }));
      return async () => {
        const now = [session, loadedBy] as const;
        session = loadedBy = user;
        madeAt = sentAt;
        const { flightData } = await serverAnswer(address, undefined);
        madeAt = null;
        [session, loadedBy] = now as [AuthUser, AuthUser];
        const headers = new Map([['content-type', 'text/x-component']]);
        // As the server sends it: each path with the leading part that Next's client takes off.
        const f = flightData.map((part: any) => [part.tree, part.seedData, part.head, part.isHeadPartial]);
        release({ headers, answer: { a: 'saved', f, b: '' } });
        await settle();
      };
    }

    async function opened(address: string) {
      await openAt(address);
      queue.state = state;
    }

    it.each(LEFT_PAGES)('takes the answer of a server action for %s as before while nothing has changed', async (_name, address) => {
      await opened(address);
      const { cache } = queue.state;
      const acted = await sendAction(address, RINA);
      commits.length = 0;
      await acted();
      expect(queue.state.cache).not.toBe(cache);
      expect(commits.length).toBeGreaterThan(0);
      expect(screen.getByText(whose(RINA, address))).toBeInTheDocument();
      expect(mockLoad).not.toHaveBeenCalled();
      expect(refreshes()).toBe(0);
    });

    it.each(LEFT_PAGES)('takes neither the layout nor the page of %s that a server action sent before the turn brings, nor a refresh after it', async (_name, address, _next, loading) => {
      await opened(address);
      const { cache } = queue.state;
      const acted = await sendAction(address, RINA);
      await act(async () => void mockRefresh());
      window.localStorage.setItem(DEVICE_TURN_KEY, 'rs-x');
      await act(async () => void window.dispatchEvent(new Event('focus')));
      commits.length = 0;
      await acted();
      expect(queue.state.cache).not.toBe(cache);
      session = loadedBy = BEA;
      expect(answers).toHaveLength(1);
      await answers[0]();
      expect(commits.length).toBeGreaterThan(0);
      expect(names()).toEqual([]);
      expect(shapes()).toEqual([loading]);
      expect(mockLoad).toHaveBeenCalledTimes(1);
    });

    describe.each([
      ['older than', -1_000],
      ['made at nearly the same time as', 200],
    ])('an answer %s the newest read', (_when, after) => {
      it.each(LEFT_PAGES)('is refused for %s, layout and page, and the server is asked once more', async (_name, address, _next, loading) => {
        session = loadedBy = BEA;
        await opened(address);
        const newest = clock;
        const acted = await sendAction(address, RINA, new Date(newest + after).toISOString());
        commits.length = 0;
        await acted();
        expect(commits.length).toBeGreaterThan(0);
        expect(commits.filter((text) => text.includes('Rina Torres'))).toEqual([]);
        expect(shapes()).toEqual([loading]);
        expect(refreshes()).toBe(1);
        await answers[0]();
        expect(screen.getByText(whose(BEA, address))).toBeInTheDocument();
        expect(commits.filter((text) => text.includes('Rina Torres'))).toEqual([]);
        expect(refreshes()).toBe(1);
        expect(mockLoad).not.toHaveBeenCalled();
      });
    });
  });

  it.each(PAGES)('refuses %s with another stamp when the load confirmed nobody', async (_name, address, next, loading) => {
    confirmed = false;
    await openAt(address);
    const left = here();
    session = CHANGED;
    await go(next);
    expect(screen.getByText(whose(CHANGED, next))).toBeInTheDocument();
    mockRefresh.mockClear();
    await back(left);
    expect(commits.filter((text) => text.includes('Rina Torres at'))).toEqual([]);
    expect(shapes()).toEqual([loading]);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });
});
