/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { AUTH_REQUIRED_ERROR } from '@/lib/signedOut';
import { noteReceived } from '@/lib/v3/plan/rosterAge';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { RunsheetArrived } from '@/v3/arrival/runsheet/RunsheetStage';
import { OfflineSupport } from '@/v3/offline/OfflineSupport';
import { loadSavedPlan } from '@/v3/offline/savedCopies';
import { OfflineStore, createMemoryArea } from '@/v3/offline/store';
import { ShellContext, type ShellContextValue } from '@/v3/shell/ShellContext';
import { WorkspaceNoAccess } from '../states';
import { ConnectedWorkspace } from '../ConnectedWorkspace';
import { fixturePlan } from '../fixtures/data';

/*
 * What the re-read of the roster names does when it says that this person's access changed, while something is open
 * over the runsheet (issue 644). An overlay's history step makes Next drop a refresh that has no answer yet, so this
 * runs Next's own router: its component with the popstate handler, its action queue and its reducers. Only the network
 * and the development overlay are stood in for.
 */
let mockStore: OfflineStore;
const mockServer = jest.fn();
jest.mock('next/dist/client/components/router-reducer/fetch-server-response', () => ({
  fetchServerResponse: (...args: unknown[]) => mockServer(...args),
}));
jest.mock('react-server-dom-webpack/client', () => ({}), { virtual: true });
jest.mock('next/dist/client/dev/hot-reloader/app/hot-reloader-app', () => ({ __esModule: true, default: ({ children }: { children: ReactNode }) => children }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/v3/offline/store', () => ({ ...jest.requireActual('@/v3/offline/store'), getOfflineStore: async () => mockStore }));
/** The edit right of every render of the open runsheet, so that a runsheet shown only for a moment counts too. */
const mockRendered: boolean[] = [];
jest.mock('@/v3/offline/OfflineWorkspace', () => {
  const { OfflineWorkspace } = jest.requireActual('@/v3/offline/OfflineWorkspace');
  return {
    OfflineWorkspace: (props: { plan: ServicePlan }) => {
      mockRendered.push(props.plan.canEdit);
      return <OfflineWorkspace {...props} />;
    },
  };
});
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/v3/awareness/client', () => {
  const none = async () => ({ success: true, available: false });
  return { awarenessClient: { heartbeat: none, getAwareness: none, getChanges: none, markSeen: none, leave: none } };
});
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));

/* eslint-disable @typescript-eslint/no-explicit-any -- Next's internals have no public types. */
// What the build puts in from staleTimes in next.config (seconds): how long the router may use a page again.
process.env.__NEXT_CLIENT_ROUTER_DYNAMIC_STALETIME = '120';
process.env.__NEXT_CLIENT_ROUTER_STATIC_STALETIME = '120';
const next = (name: string) => jest.requireActual<any>(`next/dist/client/components/${name}`);
const AppRouter = next('app-router').default;
const LayoutRouter = next('layout-router').default;
const RenderFromTemplateContext = next('render-from-template-context').default;
const { createMutableActionQueue, publicAppRouterInstance: router } = next('app-router-instance');
const { fillLazyItemsTillLeafWithHead } = next('router-reducer/fill-lazy-items-till-leaf-with-head');

const HOME = '/';
const RUNSHEET = '/services/2291';
const SIGN_IN = '/signin?returnTo=%2Fservices%2F2291';

/** The server's answer for an address: a root layout that holds this one page. */
function answerFor(address: string, page: ReactElement, canonicalUrl?: string) {
  const segment = address.split('?')[0].slice(1) || 'home';
  const tree = ['', { children: [segment, {}] }, null, null, true];
  const seedData = ['', <LayoutRouter key="root" parallelRouterKey="children" template={<RenderFromTemplateContext />} />, { children: [segment, page, {}, null, false] }, null, false];
  const flight = { pathToSegment: [], segmentPath: [], segment: '', tree, seedData, head: null, isHeadPartial: false, isRootRender: true };
  return { flightData: [flight], canonicalUrl: canonicalUrl ? new URL(canonicalUrl, window.location.origin) : undefined, couldBeIntercepted: false, prerendered: false, postponed: false, staleTime: -1 };
}

/** One queue for the file: Next allows one per page. */
const queue = createMutableActionQueue({}, null);
/** The page reads that wait for an answer, oldest first. */
let asked: Array<(answer: ReturnType<typeof answerFor>) => void>;

const PERSON = { personId: 4021, campuses: ['MNL'], accessStamp: 'stamp-1' };
const SHELL: ShellContextValue = { user: { name: 'Rina Torres', initials: 'RT', campus: 'Manila' }, confirmed: PERSON, openAccount: () => undefined };
const NOTE = 'Restricted outline.pdf';

function planFor(canEdit: boolean, name: string): ServicePlan {
  const base = fixturePlan({ canEdit, channelId: 2291 });
  return {
    ...base,
    rosterAgeMs: 0,
    keyRoles: base.keyRoles.map((role, i) => (i === 0 ? { ...role, state: 'linked', value: name, people: undefined } : role)),
    preacherNotes: canEdit ? [{ name: NOTE, path: 'x/outline.pdf', size: 10, uploadedAt: '2026-12-13T02:00:00.000Z' }] : undefined,
  };
}

const page = (plan: ServicePlan) => (
  <RunsheetArrived stamp={PERSON.accessStamp}>
    <ConnectedWorkspace
      plan={plan}
      title="Sunday Service"
      sub="Manila"
      songs={{}}
      schedule={{ dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' }}
      clock={{ dateKey: '2026-12-13', minutes: 600 }}
      identity={{ personId: PERSON.personId, campus: 'MNL' }}
    />
  </RunsheetArrived>
);

const settle = () =>
  act(async () => {
    for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setTimeout(resolve, 2));
  });
const seen = (text: string | RegExp) => screen.queryAllByText(text).length;
const editControls = () => screen.queryAllByRole('button', { name: /\. Change$|^Add activity/ }).length;
const flow = () => screen.queryByRole('list', { name: 'Service flow' });

/** What the re-read of the names answers with, once it is let go. */
let reread: (result: Awaited<ReturnType<typeof getServicePlan>>) => Promise<void>;
/** Answers the page read that came last. */
const answer = async (...given: Parameters<typeof answerFor>) => {
  asked.at(-1)!(answerFor(...given));
  await settle();
};

/** From Home to a runsheet the browser held for a minute: loaded ahead, as from a card on Home, or not. */
async function open(canEdit: boolean, ahead = false) {
  const { tree, seedData } = answerFor(HOME, <p>Home page</p>).flightData[0];
  const cache = { lazyData: null, rsc: seedData[1], prefetchRsc: null, head: null, prefetchHead: null, loading: null, parallelRoutes: new Map(), navigatedAt: 0 };
  fillLazyItemsTillLeafWithHead(0, cache, undefined, tree, seedData, null, undefined);
  Object.assign(queue, { pending: null, last: null, needsRefresh: false });
  queue.state = {
    tree,
    cache,
    prefetchCache: new Map(),
    pushRef: { pendingPush: false, mpaNavigation: false, preserveCustomHistoryState: false },
    focusAndScrollRef: { apply: false, onlyHashChange: false, hashFragment: null, segmentPaths: [] },
    canonicalUrl: HOME,
    nextUrl: null,
  };
  window.history.pushState(null, '', HOME);
  render(
    <ShellContext.Provider value={SHELL}>
      <OfflineSupport personId={PERSON.personId} />
      <AppRouter actionQueue={queue} globalErrorState={[() => null, null]} assetPrefix="" />
    </ShellContext.Provider>,
  );
  await settle();
  await act(async () => (ahead ? router.prefetch(RUNSHEET, { kind: 'full' }) : router.push(RUNSHEET)));
  await settle();
  const held = planFor(canEdit, 'Old Name');
  noteReceived(held, Date.now() - 60_000);
  await answer(RUNSHEET, page(held));
  if (ahead) await tapCard();
  expect(flow()).toBeInTheDocument();
  expect(getServicePlan).toHaveBeenCalledTimes(1);
  expect(await loadSavedPlan(PERSON, 2291)).not.toBeNull();
  asked.length = 0;
}

async function tapCard() {
  await act(async () => router.push(RUNSHEET));
  await settle();
}

/** The history step an open overlay took. */
const overlayStep = () => window.history.state.__runsheetOverlay as string | undefined;

async function openEditor() {
  fireEvent.click(screen.getAllByRole('button', { name: /Doors Open/ })[0]);
  await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  await settle();
  expect(overlayStep()).toBeDefined();
}

async function openShare() {
  fireEvent.click(screen.getAllByRole('button', { name: 'Share' })[0]);
  await settle();
  expect(overlayStep()).toBeDefined();
}

beforeEach(() => {
  asked = [];
  mockRendered.length = 0;
  mockServer.mockReset().mockImplementation(() => new Promise((resolve) => asked.push(resolve)));
  mockStore = new OfflineStore(createMemoryArea());
  jest.mocked(getServicePlan).mockReset().mockReturnValue(
    new Promise((resolve) => {
      reread = async (result) => {
        resolve(result);
        await settle();
      };
    }),
  );
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.scrollTo = jest.fn();
  window.scrollBy = jest.fn();
  Element.prototype.scrollIntoView = jest.fn();
});
afterEach(async () => {
  cleanup();
  await settle();
});

const GONE = { success: false as const, error: 'gone', notFound: true };
const NO_ACCESS = 'You do not have access to this runsheet.';

describe('a refusal while the activity editor is open', () => {
  it.each([GONE, { success: false as const, error: 'You do not have access to runsheets.' }])('takes the runsheet off the screen and its copy off the device, though no page read is ever answered: $error', async (refusal) => {
    await open(true);
    await openEditor();
    await reread(refusal);
    expect(seen(NO_ACCESS)).toBe(1);
    expect(flow()).not.toBeInTheDocument();
    expect(seen(/Doors Open/)).toBe(0);
    expect(seen(new RegExp(NOTE))).toBe(0);
    expect(await loadSavedPlan(PERSON, 2291)).toBeNull();
    // The editor's own step back is done, and the page was asked for again after it, once.
    expect(overlayStep()).toBeUndefined();
    expect(asked).toHaveLength(2);

    await answer(RUNSHEET, <RunsheetArrived refused={[2291]}><WorkspaceNoAccess /></RunsheetArrived>);
    expect(seen(NO_ACCESS)).toBe(1);
    expect(asked).toHaveLength(2);
  });

  it('leads to sign-in when the session ended, says so meanwhile, and leaves the copy on the device', async () => {
    await open(true);
    await openEditor();
    await reread({ success: false, error: AUTH_REQUIRED_ERROR });
    expect(seen("You're signed out. Sign in again to keep going.")).toBe(1);
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', SIGN_IN);
    expect(seen(NO_ACCESS)).toBe(0);
    expect(flow()).not.toBeInTheDocument();
    expect(await loadSavedPlan(PERSON, 2291)).not.toBeNull();
    expect(asked).toHaveLength(2);

    await answer('/signin', <p>Sign-in page</p>, SIGN_IN);
    expect(seen('Sign-in page')).toBe(1);
    expect(window.location.pathname + window.location.search).toBe(SIGN_IN);
  });
});

it('brings the view-only page when the edit right is gone while the activity editor is open', async () => {
  await open(true);
  await openEditor();
  await reread({ success: true, plan: planFor(false, 'Reread Name') });
  expect(editControls()).toBe(0);
  expect(seen(new RegExp(NOTE))).toBe(0);
  expect(overlayStep()).toBeUndefined();
  expect(asked).toHaveLength(2);

  await answer(RUNSHEET, page(planFor(false, 'Page Name')));
  expect(seen(/Page Name/)).toBeGreaterThan(0);
  expect(flow()).toBeInTheDocument();
  expect(asked).toHaveLength(2);
});

describe('an edit right that is new to a viewer', () => {
  const steps: Array<[string, boolean, () => void | Promise<void>]> = [
    ['Back closes a sheet', true, () => window.history.back()],
    ['Escape closes a sheet', true, () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })],
    ['a sheet is opened', false, openShare],
  ];
  it.each(steps)('comes with the page when %s before the page is answered', async (_how, sheet, step) => {
    await open(false);
    if (sheet) await openShare();
    await reread({ success: true, plan: planFor(true, 'Reread Name') });
    expect(asked).toHaveLength(1);
    expect(editControls()).toBe(0);
    await step();
    await settle();
    expect(overlayStep() === undefined).toBe(sheet);
    expect(asked).toHaveLength(2);

    await answer(RUNSHEET, page(planFor(true, 'Page Name')));
    expect(seen(/Page Name/)).toBeGreaterThan(0);
    expect(editControls()).toBeGreaterThan(0);
    expect(asked).toHaveLength(2);
  });
});

it('asks for the page once when nothing comes in between', async () => {
  await open(true);
  await reread({ success: true, plan: planFor(false, 'Reread Name') });
  await answer(RUNSHEET, page(planFor(false, 'Page Name')));
  expect(seen(/Page Name/)).toBeGreaterThan(0);
  expect(asked).toHaveLength(1);
});

it('asks no third time when the second request is lost too', async () => {
  await open(false);
  await openShare();
  await reread({ success: true, plan: planFor(true, 'Reread Name') });
  window.history.back();
  await settle();
  await openShare();
  window.history.back();
  await settle();
  expect(asked).toHaveLength(2);
  expect(flow()).toBeInTheDocument();
});

it('does not ask again when Back leaves for Home', async () => {
  await open(true);
  await reread(GONE);
  expect(asked).toHaveLength(1);
  window.history.back();
  await settle();
  expect(seen('Home page')).toBe(1);
  expect(seen(NO_ACCESS)).toBe(0);
  expect(asked).toHaveLength(1);
});

/** Back to Home before the page read is answered, so the browser keeps the old page. */
async function leave() {
  expect(asked).toHaveLength(1);
  window.history.back();
  await settle();
  expect(seen('Home page')).toBe(1);
  mockRendered.length = 0;
}

const forward = async () => {
  window.history.forward();
  await settle();
};

/** The one way to change the prep start: the pencil at the first start time (issue 645). */
const pencils = () => screen.queryAllByRole('button', { name: /^Change prep start/ }).length;
const prepSheet = () => screen.queryByRole('dialog', { name: 'Prep start time' });

describe.each(['Cards', 'Table'])('the prep start pencil in %s', (view) => {
  it.each([
    ['the edit right is lost', { success: true as const, plan: planFor(false, 'Reread Name') }, true],
    ['access is refused', GONE, false],
  ])('goes, with its open sheet, when %s, and is not there when the old page is opened again', async (_what, result, shows) => {
    await open(true);
    const showView = async () => {
      if (view === 'Table') fireEvent.click(screen.getByRole('button', { name: 'Table' }));
      await settle();
    };
    await showView();
    expect(pencils()).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: /^Change prep start/ }));
    await settle();
    expect(prepSheet()).toBeInTheDocument();

    await reread(result);
    expect(pencils()).toBe(0);
    expect(prepSheet()).not.toBeInTheDocument();
    expect(seen(/Doors Open/) > 0).toBe(shows);

    // The sheet took a history step; one Back more leaves for Home if it is still there.
    for (let i = 0; i < 2 && !seen('Home page'); i += 1) {
      window.history.back();
      await settle();
    }
    expect(seen('Home page')).toBe(1);
    await forward();
    if (shows) await showView();
    expect(pencils()).toBe(0);
    expect(seen(/Doors Open/) > 0).toBe(shows);
  });
});

describe.each<[string, () => Promise<void>]>([
  ['Forward', forward],
  ['the same card', tapCard],
])('the old page opened again with %s after leaving before the page read is answered', (_how, openAgain) => {
  it('never shows a refused runsheet, writes no copy, and asks for the page again each time, once', async () => {
    await open(true, true);
    await reread(GONE);
    const save = jest.spyOn(mockStore, 'savePlan');
    for (const requests of [2, 3]) {
      window.history.back();
      await settle();
      expect(seen('Home page')).toBe(1);
      mockRendered.length = 0;
      await openAgain();
      expect(seen(NO_ACCESS)).toBe(1);
      expect(mockRendered).toEqual([]);
      expect(asked).toHaveLength(requests);
    }
    expect(save).not.toHaveBeenCalled();
    expect(await loadSavedPlan(PERSON, 2291)).toBeNull();
    expect(getServicePlan).toHaveBeenCalledTimes(1);

    await answer(RUNSHEET, <RunsheetArrived refused={[2291]}><WorkspaceNoAccess /></RunsheetArrived>);
    expect(seen(NO_ACCESS)).toBe(1);
    expect(asked).toHaveLength(3);
  });

  it('never shows the runsheet of an ended session, and leads to sign-in', async () => {
    await open(true, true);
    await reread({ success: false, error: AUTH_REQUIRED_ERROR });
    await leave();
    await openAgain();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', SIGN_IN);
    expect(mockRendered).toEqual([]);
    expect(asked).toHaveLength(2);
    await answer('/signin', <p>Sign-in page</p>, SIGN_IN);
    expect(seen('Sign-in page')).toBe(1);
  });

  it('is view only from the first render when the edit right is gone, and says the old names are old', async () => {
    await open(true, true);
    await reread({ success: true, plan: planFor(false, 'Reread Name') });
    await leave();
    await openAgain();
    expect(flow()).toBeInTheDocument();
    expect(mockRendered.length).toBeGreaterThan(0);
    expect(mockRendered).not.toContain(true);
    expect(editControls()).toBe(0);
    expect(seen(new RegExp(NOTE))).toBe(0);
    expect(seen(/Getting the latest\./)).toBeGreaterThan(0);
    expect(asked).toHaveLength(2);
    await answer(RUNSHEET, page(planFor(false, 'Page Name')));
    expect(seen(/Page Name/)).toBeGreaterThan(0);
    expect(asked).toHaveLength(2);
  });

  it.each([
    ['a refusal', GONE],
    ['a lost edit right', { success: true as const, plan: planFor(false, 'Reread Name') }],
  ])('shows the runsheet with its edit controls once access is back after %s', async (_what, result) => {
    await open(true, true);
    await reread(result);
    await leave();
    await openAgain();
    expect(editControls()).toBe(0);
    await answer(RUNSHEET, page(planFor(true, 'Page Name')));
    expect(seen(NO_ACCESS)).toBe(0);
    expect(seen(/Page Name/)).toBeGreaterThan(0);
    expect(editControls()).toBeGreaterThan(0);
    expect(asked).toHaveLength(2);
    expect(await loadSavedPlan(PERSON, 2291)).not.toBeNull();
  });
});

it('keeps a refusal that comes after the person left', async () => {
  await open(true);
  window.history.back();
  await settle();
  mockRendered.length = 0;
  await reread(GONE);
  expect(asked).toHaveLength(0);
  await forward();
  expect(seen(NO_ACCESS)).toBe(1);
  expect(mockRendered).toEqual([]);
  expect(await loadSavedPlan(PERSON, 2291)).toBeNull();
  expect(asked).toHaveLength(1);
});
