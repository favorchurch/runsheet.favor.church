/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Suspense, lazy, useInsertionEffect, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server.node';
import RunsheetTabLayout from '@/app/(v3)/runsheet/layout';
import RunsheetTabLoading from '@/app/(v3)/runsheet/loading';
import ServiceWorkspaceLayout from '@/app/(v3)/services/layout';
import ServiceWorkspaceLoading from '@/app/(v3)/services/loading';
import ServiceWorkspacePage from '@/app/(v3)/services/[channelId]/page';
import { rememberDay } from '@/v3/service-day/day';
import { trackPlace } from '@/v3/service-day/place';
import { createZoomStore } from '@/v3/bulk/zoom/zoomStore';
import { pressCompare, dayBar } from '@/v3/actions/__fixtures__/compareMenu';
import { ActivityEditor } from '@/v3/editor/ActivityEditor';
import { OVERLAY_KEY } from '@/v3/ui/overlayHistory';
import { diffSourcePlan, diffServiceApi } from '@/v3/actions/fixtures/compareDiff';
import { FIXTURE_NOW } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { StubGrid } from '@/v3/workspace/__fixtures__/stubGrid';
import { fixtureActions } from '@/v3/workspace/fixtures/data';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { OfflineSupport } from '@/v3/offline/OfflineSupport';
import { reportActionError, resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { UpdatePrompt } from '@/v3/recovery/UpdatePrompt';
import { loadSavedPlan, loadTabService, saveTabService } from '@/v3/offline/savedCopies';
import { OfflineStore, createMemoryArea, toCachedServicePlan, type KeyValueArea } from '@/v3/offline/store';
import { formatConfirmed } from '@/v3/offline/time';
import { RunsheetTabContent } from '@/v3/runsheet-tab/RunsheetTabContent';
import { AppShell } from '@/v3/shell/AppShell';
import { resetReadAccessForTests } from '@/v3/shell/readAccess';
import { toConfirmedPerson } from '@/v3/shell/confirmedPerson';
import { requireV3User } from '@/v3/signin/gate';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import type { ServiceWorkspaceProps } from '@/v3/workspace/ServiceWorkspace';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import type { ServicePlan } from '@/lib/v3/plan/types';
import type { AuthUser } from '@/types/AuthUser';
import { HomeArrival } from '../../home/HomeArrival';
import { HomeStage } from '../../home/HomeStage';
import { RunsheetArrived, RunsheetStage } from '../RunsheetStage';
import { SavedRunsheet } from '../SavedRunsheet';

/*
 * The saved runsheet as the app puts it together: the route's layout, its loading state and its page,
 * inside the shell, with only the gate, Rock's reads, the server actions and the device store stood in for.
 */
let mockStore: OfflineStore;
let mockArea: KeyValueArea;
let mockPath = '/services/2291';
const mockRefresh = jest.fn();
const mockReplace = jest.fn();
/** Every server action or fetch that ran, by name. */
const mockSent: string[] = [];
/** A server action module in which every action is only written down. A declaration: the mocks below are hoisted. */
function mockActions() {
  return new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === '__esModule') return true;
        if (name === 'then') return undefined;
        return () => {
          mockSent.push(String(name));
          return Promise.resolve({ success: false, status: 'failed', error: 'no' });
        };
      },
    },
  );
}

jest.mock('@/server-actions/v3/plan/activities', () => mockActions());
jest.mock('@/server-actions/v3/plan/saveDraft', () => mockActions());
jest.mock('@/server-actions/v3/plan/saveField', () => mockActions());
jest.mock('@/server-actions/v3/plan/applySectionChange', () => mockActions());
jest.mock('@/server-actions/v3/plan/applyOfflineBatch', () => mockActions());
jest.mock('@/server-actions/v3/keyRoles/changeKeyRole', () => mockActions());
jest.mock('@/server-actions/v3/keyRoles/getKeyRoleTeam', () => mockActions());
jest.mock('@/server-actions/v3/prep/prepStart', () => mockActions());
jest.mock('@/server-actions/v3/apply/applyToTarget', () => mockActions());
jest.mock('@/server-actions/v3/apply/listApplyTargets', () => mockActions());
jest.mock('@/server-actions/v3/apply/readApplyTarget', () => mockActions());
jest.mock('@/server-actions/v3/store/awareness', () => mockActions());
jest.mock('@/server-actions/v3/store/changeLog', () => mockActions());
jest.mock('@/server-actions/v3/store/restoreAppliedDeletes', () => mockActions());
jest.mock('@/server-actions/searchRockPeople', () => mockActions());
jest.mock('@/server-actions/rockSearchSongs', () => mockActions());
jest.mock('@/server-actions/rockDeleteServiceRunsheet', () => mockActions());
jest.mock('@/server-actions/rockDuplicateServiceRunsheet', () => mockActions());
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels', () => ({ rockGetAvailableRunsheetChannels: jest.fn() }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({ isValidChannelId: (id: number) => Number.isSafeInteger(id) && id > 0 }));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/workspace/loadSongs', () => ({ loadWorkspaceSongs: jest.fn(async () => ({})) }));
// The real workspace, with what it is given written down.
const mockGiven: ServiceWorkspaceProps[] = [];
jest.mock('@/v3/workspace/ServiceWorkspace', () => {
  const actual = jest.requireActual('@/v3/workspace/ServiceWorkspace');
  const { createElement } = jest.requireActual('react');
  return {
    ...actual,
    ServiceWorkspace: (props: ServiceWorkspaceProps) => {
      mockGiven.push(props);
      return createElement(actual.ServiceWorkspace, props);
    },
  };
});
jest.mock('@/v3/offline/store', () => ({
  ...jest.requireActual('@/v3/offline/store'),
  getOfflineStore: async () => mockStore,
}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/arrival/runsheet/saved.css', () => ({}));
jest.mock('@/v3/home/home-day.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => ({ toast: null, others: [], editing: {} }) }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));
jest.mock('next/navigation', () => ({
  usePathname: () => mockPath,
  useParams: () => ({ channelId: mockPath.split('/')[2] }),
  useRouter: () => ({ prefetch: jest.fn(), refresh: mockRefresh, push: jest.fn(), replace: mockReplace }),
}));

// The compare tests render both services: on a busy machine that takes more than the default second.
configure({ asyncUtilTimeout: 5000 });

/** Sunday 13 December in Manila. 7:00, before the service; 9:47, while it runs. The copy was read at 6:41. */
const BEFORE = new Date('2026-12-12T23:00:00.000Z');
const DURING = new Date('2026-12-13T01:47:00.000Z');
const READ_AT = '2026-12-12T22:41:00.000Z';
const NAME = 'MNL Sunday Service // December 13, 2026 // 9AM';

const member = (campuses: string[]) =>
  ({ contact: { id: 4021, fullName: 'Rina Torres', campusId: 1 }, rolesMap: {}, access: { runsheetCampuses: campuses } }) as unknown as AuthUser;
const RINA = member(['MNL']);
const RINA_NARROWED = member([]);
const PERSON = { personId: 4021, accessStamp: viewerStamp(RINA)! };

const planOf = (options: { canEdit?: boolean; channelId?: number; notes?: boolean } = {}): ServicePlan => {
  const { canEdit = true, channelId = 2291, notes = true } = options;
  return { ...fixturePlan({ canEdit, entitled: notes, channelId, name: NAME }), loadedAt: READ_AT };
};

/** A copy on the device, as an earlier open left it. */
async function keep(plan: ServicePlan = planOf(), user: AuthUser = RINA) {
  await mockStore.ensureIdentity(4021);
  await mockStore.savePlan(
    { personId: 4021, campus: 'MNL' },
    { channelId: plan.channelId, plan, title: 'Sunday Service', sub: '', songs: {}, confirmedAt: READ_AT, stamp: viewerStamp(user)! },
  );
}
const kept = (channelId = 2291) => loadSavedPlan(PERSON, channelId, mockStore);

const settle = () =>
  act(async () => {
    for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });

const shell = (children: ReactNode, confirmed: typeof PERSON | null = PERSON) => (
  <AppShell user={{ name: 'Rina Torres', initials: 'RT', campus: 'Manila' }} confirmed={confirmed && { ...toConfirmedPerson(RINA)!, ...confirmed }}>
    <OfflineSupport personId={confirmed?.personId ?? null} />
    {children}
  </AppShell>
);

/** /services/[id] with `children` in its layout: the loading state, or what the page answered. */
async function link(children: ReactNode = <ServiceWorkspaceLoading />, channelId = 2291, confirmed?: typeof PERSON | null) {
  mockPath = `/services/${channelId}`;
  return shell(ServiceWorkspaceLayout({ children }), confirmed);
}
const tab = (children: ReactNode = <RunsheetTabLoading />) => shell(<RunsheetTabLayout>{children}</RunsheetTabLayout>);

async function open(tree: ReactElement) {
  const view = render(tree);
  await settle();
  const show = async (next: ReactElement) => {
    view.rerender(next);
    await settle();
  };
  return { ...view, show };
}

/** The page's answer for this plan. */
async function page(plan: ServicePlan = planOf(), user: AuthUser = RINA) {
  jest.mocked(requireV3User).mockResolvedValue(user);
  jest.mocked(getServicePlan).mockResolvedValue({ success: true, plan });
  return ServiceWorkspacePage({ params: Promise.resolve({ channelId: String(plan.channelId) }) });
}

async function failedPage(error: string, user: AuthUser = RINA) {
  jest.mocked(requireV3User).mockResolvedValue(user);
  jest.mocked(getServicePlan).mockResolvedValue({ success: false, error });
  return ServiceWorkspacePage({ params: Promise.resolve({ channelId: '2291' }) });
}

const chip = () => document.querySelector('.v3-rs-chip');
const barNote = () => document.querySelector('.v3-rs-note-bar');
const floatNote = () => document.querySelector<HTMLElement>('.v3-rs-note-float');
const skeleton = () => screen.queryByText('Loading the runsheet');
/** The button of the activity with exactly this title. */
const row = (title: string) => screen.getByText(title).closest('button')!;
const workspaces = () => document.querySelectorAll('.v3-ws');
/** Every row's box: `saved` on the copy, 40 lower on the fresh runsheet. The header ends above them. */
const rowsMove = () =>
  jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const top = this.tagName === 'HEADER' ? 0 : document.querySelector('.v3-wsbar[data-saved]') ? 100 : 140;
    return { top, bottom: top + 40, left: 0, right: 0, width: 0, height: 40, x: 0, y: top, toJSON: () => null } as DOMRect;
  });

beforeEach(() => {
  jest.useFakeTimers({
    now: BEFORE,
    doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
  });
  jest.clearAllMocks();
  resetReadAccessForTests();
  mockSent.length = 0;
  mockGiven.length = 0;
  mockPath = '/services/2291';
  mockArea = createMemoryArea();
  mockStore = new OfflineStore(mockArea);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/services/2291');
  document.elementFromPoint = jest.fn(() => document.body);
  Range.prototype.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, toJSON: () => null });
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) as unknown as DOMRectList;
  window.scrollTo = jest.fn();
  window.scrollBy = jest.fn();
  window.scrollY = 0;
  Element.prototype.scrollIntoView = jest.fn();
  global.fetch = jest.fn(async (input: unknown) => {
    mockSent.push(`fetch ${String(input)}`);
    return { ok: false, json: async () => null } as Response;
  }) as typeof fetch;
});
/** What a test put in the page by hand, taken out whether or not it passed. */
const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) act(cleanup);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the saved runsheet of a service link', () => {
  it('reads and shows nothing until the gate has confirmed the person', async () => {
    await keep();
    const read = jest.spyOn(mockStore, 'readAs');
    await open(await link(undefined, 2291, null));
    expect(read).not.toHaveBeenCalled();
    expect(skeleton()).toBeInTheDocument();
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
  });

  it('shows the copy of the next runsheet after one that has arrived (issue 644)', async () => {
    await keep(planOf({ channelId: 3302 }));
    const view = await open(await link(await page()));
    expect(chip()).toBeNull();
    await view.show(await link(undefined, 3302));
    expect(chip()).toHaveTextContent(`From ${formatConfirmed(READ_AT)}`);
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
  });

  it('shows the copy at once, with its time, and tells a planner editing comes after', async () => {
    await keep();
    await open(await link());
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    // jsdom applies no stylesheet, so the hidden loading state is there too: the copy is the one first.
    expect(screen.getAllByRole('heading', { level: 1 })[0]).toHaveTextContent('Sunday Service · 9AM');
    expect(document.querySelector('.v3-ws-sub')).toHaveTextContent('Sun 13 Dec · Manila · Main Auditorium');
    expect(chip()).toHaveTextContent(`From ${formatConfirmed(READ_AT)}`);
    expect(chip()!.querySelector('.v3-spin')).not.toBeNull();
    // The time is said here under 900 only, where the header chip has no room for it.
    expect(barNote()!.querySelector('.v3-rs-from')).toHaveTextContent(`From ${formatConfirmed(READ_AT)}.`);
    expect(barNote()!.textContent).toBe(`From ${formatConfirmed(READ_AT)}. Getting the latest. You can edit after that.`);
    expect(barNote()!.closest('.v3-wsbar[data-saved]')).not.toBeNull();
    expect(floatNote()).toHaveTextContent(`From ${formatConfirmed(READ_AT)}. Getting the latest. You can edit after that.`);
    expect(floatNote()).not.toHaveAttribute('data-running');
    // The loading state waits between the two marks the stylesheet hides it by.
    const next = document.querySelector('.v3-rs-next')!;
    expect(next.nextElementSibling).toHaveAttribute('aria-busy', 'true');
    expect(next.nextElementSibling!.nextElementSibling).toHaveClass('v3-rs-end');
  });

  it('tells a viewer nothing about editing', async () => {
    await keep(planOf({ canEdit: false, notes: false }));
    await open(await link());
    for (const note of [barNote()!, floatNote()!]) expect(note.textContent).toBe(`From ${formatConfirmed(READ_AT)}. Getting the latest.`);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['nothing is saved', () => mockStore.ensureIdentity(4021)],
    ['the copy was saved with other access', () => keep(planOf(), RINA_NARROWED)],
  ])('shows the skeleton when %s', async (_name, given) => {
    await given();
    await open(await link());
    expect(skeleton()).toBeInTheDocument();
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
    expect(document.querySelector('.v3-rs-next')).toBeNull();
  });

  it('says the preacher notes are loading only where the section was shown', async () => {
    await keep();
    const view = await open(await link());
    const sections = screen.getAllByRole('region', { name: 'Preacher notes' });
    expect(sections).toHaveLength(1);
    expect(sections[0]).toHaveTextContent('Loading');
    expect(screen.getByRole('button', { name: /^Preacher notes\s*Loading/ })).toBeInTheDocument();
    expect(view.container).not.toHaveTextContent('Rooted-part-3');
    view.unmount();

    await keep(planOf({ notes: false }));
    const without = await open(await link());
    expect(without.container).not.toHaveTextContent('Preacher notes');
  });

  it('sends nothing and stores no draft, whatever is pressed or typed', async () => {
    await keep();
    const drafts = jest.spyOn(mockStore, 'saveDraft');
    const view = await open(await link());
    const pressed = new Set<Element>();
    const reach = () =>
      Array.from(document.querySelectorAll('button, a[href], input, textarea, select, [tabindex], [contenteditable], [role="menuitem"], [role="menuitemradio"], li')).filter(
        (el) => !pressed.has(el),
      );
    const keys = ['Enter', ' ', 'Delete', 'Backspace', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'e', 'n', 'd', 'r'];
    for (let round = 0; round < 4; round += 1) {
      for (const el of reach()) {
        pressed.add(el);
        if (!el.isConnected) continue;
        fireEvent.pointerDown(el, { pointerType: 'touch', button: 0 });
        fireEvent.pointerUp(el, { pointerType: 'touch', button: 0 });
        fireEvent.click(el);
        fireEvent.doubleClick(el);
        fireEvent.contextMenu(el);
        for (const key of keys) fireEvent.keyDown(el, { key });
        fireEvent.keyDown(el, { key: 'z', ctrlKey: true });
        fireEvent.keyDown(el, { key: 'z', metaKey: true, shiftKey: true });
        if (el.matches('input, textarea')) fireEvent.change(el, { target: { value: 'typed' } });
        fireEvent.input(el, {});
      }
      await settle();
    }
    // A long press on a row, which starts reordering where editing is on.
    fireEvent.pointerDown(row('Doors Open'), { pointerType: 'touch', button: 0, clientX: 5, clientY: 5 });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700));
    });
    expect(pressed.size).toBeGreaterThan(40);
    expect(mockSent).toEqual([]);
    expect(drafts).not.toHaveBeenCalled();
    expect(await mockArea.keys('drafts')).toEqual([]);
    expect(Object.keys(window.localStorage).filter((key) => /draft|unsaved/i.test(key))).toEqual([]);
    expect(view.container.querySelector('input:not([type="radio"]), textarea, [contenteditable="true"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(add|edit|delete|duplicate|save|reorder|change|assign|start|apply|finish)\b/i })).not.toBeInTheDocument();
  });

  it('gives the workspace a plan it cannot edit and nothing to act with', async () => {
    await keep();
    await open(await link());
    expect(mockGiven.length).toBeGreaterThan(0);
    for (const given of mockGiven) {
      expect(given.plan.canEdit).toBe(false);
      const { actions, onChangeRole, live, onLayoutChange, renderEditor, renderBulk, moreItems, headerTools, draft, copyUndo, compare, flushSaves, fieldSync } = given;
      expect([actions, onChangeRole, live, onLayoutChange, renderEditor, renderBulk, moreItems, headerTools, draft, copyUndo, compare, flushSaves, fieldSync]).toEqual(Array(13).fill(undefined));
      expect(given.prep).not.toHaveProperty('client');
      expect(given.prep).not.toHaveProperty('onStart');
    }
  });

  it('warns with the time of the copy while the service runs, and works no live state out of it', async () => {
    jest.setSystemTime(DURING);
    await keep();
    const view = await open(await link());
    const line = `Service is running. This copy is from ${formatConfirmed(READ_AT)}. Getting the latest.`;
    expect(floatNote()).toHaveAttribute('data-running');
    expect(floatNote()).toHaveTextContent(line);
    expect(barNote()).toHaveTextContent(line);
    expect(view.container.querySelector('.v3-ws-now')).toBeNull();
    expect(view.container.querySelector('.v3-ws-live')).toBeNull();
    expect(view.container.querySelector('.v3-ws-earlier')).toBeNull();
    expect(view.container.querySelector('.v3-ws')).toHaveAttribute('data-phase', 'upcoming');
  });

  it('keeps the copy of a running service when the fresh read fails, with a way to try again', async () => {
    jest.setSystemTime(DURING);
    await keep();
    const view = await open(await link());
    await view.show(await link(await failedPage('Could not load this service plan right now.')));
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    expect(floatNote()).toHaveAttribute('data-running');
    expect(floatNote()).toHaveTextContent('Could not get the latest.');
    fireEvent.click(within(floatNote()!).getByRole('button', { name: 'Try again' }));
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    fireEvent.click(within(floatNote()!).getByRole('button', { name: 'Try again' }));
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    // Tried again, and it answered.
    await view.show(await link(await page()));
    expect(floatNote()).toBeNull();
    expect(workspaces()).toHaveLength(1);
  });

  it('takes the copy of a running service away when the read that failed has another stamp', async () => {
    jest.setSystemTime(DURING);
    await keep();
    const view = await open(await link());
    expect(chip()).toBeInTheDocument();
    const bea = { ...RINA, contact: { ...RINA.contact, id: 5150 } } as unknown as AuthUser;
    await view.show(await link(await failedPage('Rock did not answer', bea)));
    expect(chip()).toBeNull();
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
  });

  it('shows the usual error when the read fails and the service is not running, and keeps the copy', async () => {
    await keep();
    const view = await open(await link());
    await view.show(await link(await failedPage('Could not load this service plan right now.')));
    expect(screen.getByRole('alert')).toHaveTextContent('The runsheet could not be loaded.');
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
    expect(document.querySelector('.v3-rs-next')).toBeNull();
    expect(await kept()).not.toBeNull();

    // Rock said no: going offline after that does not bring the copy back.
    jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it.each([
    ['access was lost', 'You do not have access to this runsheet.'],
    ['the runsheet is gone', 'Runsheet not found'],
  ])('takes the copy off the screen and off the device when %s', async (_name, error) => {
    jest.setSystemTime(DURING);
    await keep();
    await keep(planOf({ channelId: 2292 }));
    const view = await open(await link());
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    await view.show(await link(await failedPage(error)));
    expect(screen.getByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument();
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
    expect(await kept()).toBeNull();
    expect(await kept(2292)).not.toBeNull();
  });

  it('puts the fresh runsheet in its place with the same rows open, the same focus and the same place read', async () => {
    await keep(planOf({ canEdit: false, notes: false }));
    const view = await open(await link());
    fireEvent.click(row('Doors Open'));
    expect(row('Doors Open')).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: /^Key roles/ }));
    fireEvent.click(screen.getByRole('button', { name: 'View: All' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Audio/ }));
    row('Doors Open').focus();
    // The person has scrolled; in the fresh view the same row sits 40 lower.
    window.scrollY = 200;
    rowsMove();

    await view.show(await link(await page(planOf({ canEdit: false, notes: false }))));
    expect(workspaces()).toHaveLength(1);
    expect(chip()).toBeNull();
    expect(floatNote()).toBeNull();
    expect(row('Doors Open')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /^Key roles/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'View: Audio' })).toBeInTheDocument();
    expect(document.activeElement).toBe(row('Doors Open'));
    expect(window.scrollBy).toHaveBeenCalledWith(0, 40);
  });

  it.each([
    ['planner', true, BEFORE],
    ['viewer', false, BEFORE],
    ['running planner', true, DURING],
  ])('opens the focused activity after a scrolled saved copy for a %s', async (_role, canEdit, when) => {
    jest.setSystemTime(when);
    const plan = planOf({ canEdit });
    const id = plan.activities[0].id;
    await keep(plan);
    window.history.replaceState(null, '', `/services/2291?activity=${id}`);
    const view = await open(await link());
    window.scrollY = 200;
    rowsMove();
    jest.mocked(requireV3User).mockResolvedValue(RINA);
    jest.mocked(getServicePlan).mockResolvedValue({ success: true, plan });
    const answer = await ServiceWorkspacePage({ params: Promise.resolve({ channelId: '2291' }), searchParams: Promise.resolve({ activity: String(id) }) });
    await view.show(await link(answer));
    expect(window.scrollTo).toHaveBeenCalledWith(0, 332);
    expect(screen.getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'true');
    if (canEdit) expect(screen.getByRole('complementary', { name: 'Edit activity' })).toBeInTheDocument();
    else expect(screen.queryByRole('complementary', { name: 'Edit activity' })).not.toBeInTheDocument();
  });

  it.each([[false, false], [false, true], [true, true]])('opens a tapped activity after Compare over Table (saved: %s, loading: %s)', async (saved, slow) => {
    const source = diffSourcePlan();
    const loaded = await diffServiceApi('').loadPlan(3303);
    if (!loaded.success) throw new Error('fixture');
    const target = loaded.plan;
    if (saved) await keep(target);
    const navigate = jest.fn();
    function Source() {
      const compare = useCompareSet({ plan: source, api: diffServiceApi(''), now: FIXTURE_NOW, offline: false });
      return <ServiceWorkspace title="Sunday Service" time="9:00 AM" sub="Sun 13 Dec" campus="Manila" plan={source} offline={false} layout="bulk" renderBulk={() => <StubGrid />} actions={fixtureActions(source)} compare={compare} navigate={navigate} />;
    }
    window.history.replaceState(null, '', '/services/3301');
    const view = await open(shell(<Source />));
    await dayBar();
    pressCompare('MNL Sunday Service · 4:00 PM · today');
    await screen.findByRole('link', { name: /, open Sermon in 4PM$/ });
    fireEvent.click(screen.getAllByRole('link', { name: /, open Sermon in 4PM$/ })[0]);
    const href = navigate.mock.calls[0][0] as string;
    const id = new URL(href, 'http://localhost').searchParams.get('activity')!;
    jest.mocked(requireV3User).mockResolvedValue(RINA);
    jest.mocked(getServicePlan).mockResolvedValue({ success: true, plan: target });
    const answer = await ServiceWorkspacePage({ params: Promise.resolve({ channelId: '3303' }), searchParams: Promise.resolve({ activity: id }) });
    function Commit({ children }: { children: ReactNode }) {
      useInsertionEffect(() => { window.history.pushState(null, '', href); }, []);
      return <>{children}</>;
    }
    rowsMove();
    if (slow) {
      await view.show(await link(<ServiceWorkspaceLoading />, 3303));
      if (saved) { expect(chip()).toBeInTheDocument(); window.scrollY = 200; }
    }
    await view.show(await link(<Commit>{answer}</Commit>, 3303));
    expect(screen.getByRole('complementary', { name: 'Edit activity' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'true');
    expect(window.scrollTo).toHaveBeenCalledWith(0, saved ? 332 : 132);
    // The tapped time left an overlay, so for a second no overlay steps back: the next test starts after it.
    await act(() => new Promise((resolve) => setTimeout(resolve, 1_000)));
  });

  it.each([
    [false, false],
    [true, false],
    [false, true],
  ])('arrives at the focused editor from Compare without a saved copy (loading first: %s, late router answer: %s)', async (slow, late) => {
    const plan = planOf();
    const id = plan.activities[0].id;
    rememberDay(2291, [{ channelId: 2290, text: '8AM' }, { channelId: 2291, text: '9AM' }]);
    const stop = trackPlace(2290, () => ({ layout: 'timeline', team: 'all', zoom: createZoomStore(), cards: null, table: null }));
    cleanups.push(stop, () => rememberDay(2291, []));
    window.history.replaceState(null, '', '/services/2290?view=compare&compare=source');
    jest.mocked(requireV3User).mockResolvedValue(RINA);
    jest.mocked(getServicePlan).mockResolvedValue({ success: true, plan });
    const answer = await ServiceWorkspacePage({ params: Promise.resolve({ channelId: '2291' }), searchParams: Promise.resolve({ activity: String(id) }) });
    const href = `/services/2291?activity=${id}`;
    function Commit({ children }: { children: ReactNode }) {
      useInsertionEffect(() => { window.history.pushState(null, '', href); }, []);
      return <>{children}</>;
    }
    rowsMove();
    const view = await open(await link(slow ? <ServiceWorkspaceLoading /> : <Commit>{answer}</Commit>));
    if (slow) await view.show(await link(<Commit>{answer}</Commit>));
    expect(screen.getByRole('complementary', { name: 'Edit activity' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cards' })).toHaveAttribute('aria-pressed', 'true');
    expect(window.scrollTo).toHaveBeenCalledWith(0, 132);
    // Next's HistoryUpdater replaces the entry's state on a late server answer, with its own keys only.
    if (late) act(() => window.history.replaceState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: [] }, '', window.location.href));
    fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
    await settle();
    await waitFor(() => expect(window.history.state?.[OVERLAY_KEY]).toBeUndefined());
    expect(window.location.search).not.toContain('activity=');
    act(() => window.history.back());
    await waitFor(() => expect(window.location.search).toContain('compare=source'));
  });

  /** Every animation stays in flight until the returned call, as a leaving editor's does on screen. */
  function holdAnimations() {
    const held: Array<() => void> = [];
    Element.prototype.animate = jest.fn(() => {
      let done = () => {};
      const finished = new Promise<unknown>((resolve) => (done = () => resolve(null)));
      held.push(done);
      return { finished, cancel: () => {} } as unknown as Animation;
    });
    cleanups.push(() => delete (Element.prototype as Partial<Element>).animate);
    return async () => {
      held.splice(0).forEach((done) => done());
      await settle();
    };
  }

  /** The selector of workspace.css's rule that takes the taps away from the editor's box, under 1180. */
  function takesNoTaps(): string {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/v3/workspace/workspace.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/@media \(max-width: 1179px\) \{\s*([^{}]*\.v3-ws-editor[^{}]*)\{\s*pointer-events: none;/g)];
    expect(rules).toHaveLength(1);
    return rules[0][1].trim();
  }

  /** 9AM compared with 4PM, the real editor open over it on 9AM's own Sermon. */
  async function realEditorOverCompare() {
    const source = diffSourcePlan();
    const navigate = jest.fn((href: string) => window.history.pushState(null, '', href));
    function Source() {
      const compare = useCompareSet({ plan: source, api: diffServiceApi(''), now: FIXTURE_NOW, offline: false });
      return (
        <ServiceWorkspace
          title="Sunday Service"
          time="9:00 AM"
          sub="Sun 13 Dec"
          campus="Manila"
          plan={source}
          offline={false}
          actions={fixtureActions(source)}
          compare={compare}
          navigate={navigate}
          renderEditor={(activity, close) => <ActivityEditor activity={activity} plan={source} services={{}} onSongPicked={() => undefined} onClose={close} />}
        />
      );
    }
    window.history.replaceState(null, '', '/services/3301');
    // The app's root carries .v3, which the stylesheet's rules start from.
    const view = await open(
      <div className="v3">
        {shell(<Source />)}
      </div>,
    );
    await dayBar();
    pressCompare('MNL Sunday Service · 4:00 PM · today');
    await screen.findByRole('link', { name: /, open Sermon in 4PM$/ });
    const land = holdAnimations();
    const time = (service: string, title = 'Sermon') => screen.getAllByRole('link', { name: new RegExp(`, open ${title} in ${service}$`) })[0];
    fireEvent.click(time('9AM'));
    await settle();
    const aside = () => screen.getByRole('complementary', { name: 'Edit activity' });
    const section = () => aside().querySelector('.v3-ed')!;
    const close = () => fireEvent.click(screen.getByRole('button', { name: 'Close editor' }));
    return { view, navigate, land, time, aside, section, close };
  }

  it('lets a compared time be tapped while the editor is leaving, and arrives with one editor and one Back to Compare (issue 759)', async () => {
    const loaded = await diffServiceApi('').loadPlan(3303);
    if (!loaded.success) throw new Error('fixture');
    const { view, navigate, land, time, aside, section, close } = await realEditorOverCompare();
    expect(aside().matches(takesNoTaps())).toBe(false);
    close();
    expect(section()).toHaveAttribute('inert');
    expect(aside().matches(takesNoTaps())).toBe(true);

    fireEvent.click(time('4PM'));
    expect(navigate).toHaveBeenCalledTimes(1);
    const id = new URL(window.location.href).searchParams.get('activity')!;
    jest.mocked(requireV3User).mockResolvedValue(RINA);
    jest.mocked(getServicePlan).mockResolvedValue({ success: true, plan: loaded.plan });
    const answer = await ServiceWorkspacePage({ params: Promise.resolve({ channelId: '3303' }), searchParams: Promise.resolve({ activity: id }) });
    rowsMove();
    await view.show(await link(answer, 3303));
    await land();
    expect(screen.getAllByRole('complementary', { name: 'Edit activity' })).toHaveLength(1);

    close();
    await land();
    await waitFor(() => expect(window.history.state?.[OVERLAY_KEY]).toBeUndefined());
    act(() => window.history.back());
    await waitFor(() => expect(window.location.search).toContain('compare='));
    expect(window.location.pathname).toBe('/services/3301');
  });

  it.each(['the same activity', 'another activity'])("keeps an editor opened on %s while the last one is still leaving (issue 759)", async (which) => {
    const { land, time, aside, section, close } = await realEditorOverCompare();
    const title = () => within(aside()).getAllByRole('textbox')[0];
    const before = (title() as HTMLInputElement).value;
    const other = screen.getAllByRole('link', { name: /, open .* in 9AM$/ }).find((a) => !a.getAttribute('aria-label')?.includes('Sermon') && !a.textContent?.includes('Sermon'))!;
    const tapped = /, open (.+) in 9AM$/.exec(other.getAttribute('aria-label')!)![1];
    close();
    fireEvent.click(which === 'the same activity' ? time('9AM') : other);
    await settle();
    await land();
    expect(section()).not.toHaveAttribute('inert');
    if (which === 'the same activity') expect(title()).toHaveValue(before);
    else expect(title()).toHaveValue(tapped);
  });

  it('swaps the copy for the fresh runsheet without fading it, and fades the page after it (issue 653)', async () => {
    const faded = () => document.querySelectorAll('main [data-fade]').length;
    await keep();
    const view = await open(await link());
    expect(chip()).toBeInTheDocument();
    await view.show(await link(await page()));
    expect(chip()).toBeNull();
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    expect(faded()).toBe(0);

    mockPath = '/roster';
    await view.show(shell(<section className="v3-page">Roster</section>));
    expect(faded()).toBe(1);
  });

  it('fades the page a tap opens while the copy is still on screen (issue 653)', async () => {
    await keep();
    const view = await open(await link());
    expect(chip()).toBeInTheDocument();
    mockPath = '/roster';
    await view.show(shell(<section className="v3-page">Roster</section>));
    expect(chip()).toBeNull();
    expect(screen.getByText('Roster', { selector: '.v3-page' })).toHaveAttribute('data-fade');
  });

  it.each([
    ['before the service', BEFORE],
    ['while it runs', DURING],
  ])('leaves a reader at the top where they are, %s', async (_name, when) => {
    jest.setSystemTime(when);
    await keep();
    const view = await open(await link());
    rowsMove();
    await view.show(await link(await page()));
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    expect(window.scrollBy).not.toHaveBeenCalled();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('offers nothing of an unsaved draft until the fresh runsheet is in', async () => {
    await keep();
    const plan = planOf();
    await mockStore.saveDraft({
      version: 1,
      personId: 4021,
      campus: 'MNL',
      channelId: 2291,
      base: toCachedServicePlan(plan),
      fields: [{ opId: 'a', key: `${plan.activities[0].id}:Title`, itemId: plan.activities[0].id, field: 'Title', base: 'Runsheet Huddle', value: 'Huddle, typed offline' }],
      moves: [],
      status: 'local',
      updatedAt: READ_AT,
    });
    const view = await open(await link());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('Huddle, typed offline');
    await view.show(await link(await page()));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('leaves the view named in the address for the fresh runsheet', async () => {
    window.history.replaceState(null, '', '/services/2291?view=bulk');
    await keep();
    await open(await link());
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    expect(window.location.search).toBe('?view=bulk');
  });

  it('shows the reload offer of a tab from an older version outside what the copy hides', async () => {
    await keep();
    resetAppUpdateForTests();
    cleanups.push(resetAppUpdateForTests);
    await open(await link());
    // As in the app's layout: the offer comes after the page, in the same main.
    const view = render(<UpdatePrompt />, { container: screen.getByRole('main').appendChild(document.createElement('div')) });
    act(() => void reportActionError(new UnrecognizedActionError('Server Action "abc" was not found on the server.')));
    await settle();

    expect(chip()).not.toBeNull();
    const reload = screen.getByRole('button', { name: 'Reload' });
    expect(reload).toBeEnabled();
    const end = document.querySelector('.v3-rs-end')!;
    // After the end mark, which the rule that hides the loading state stops at.
    expect(end.compareDocumentPosition(view.container) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  const TEMPLATE = 'MNL // Runsheet Master Template';
  // By name: the loading state behind the copy has a heading too, which jsdom does not hide.
  const titled = (name: string) => screen.getByRole('heading', { level: 1, name });

  it('opens a saved template under the same title as the fresh one', async () => {
    const plan = { ...planOf(), name: TEMPLATE, templateName: 'Sunday Template' };
    await keep(plan);
    expect((await kept())!.plan.templateName).toBe('Sunday Template');

    const view = await open(await link());
    expect(chip()).not.toBeNull();
    expect(titled('Sunday Template')).toBeInTheDocument();

    await view.show(await link(await page(plan)));
    expect(chip()).toBeNull();
    expect(titled('Sunday Template')).toBeInTheDocument();
  });

  it('still opens a template copy saved without its own name', async () => {
    await keep({ ...planOf(), name: TEMPLATE });
    await open(await link());
    expect(chip()).not.toBeNull();
    expect(titled(TEMPLATE)).toBeInTheDocument();
  });

  it('asks Rock for the plan once, as before', async () => {
    await keep();
    const view = await open(await link());
    await view.show(await link(await page()));
    expect(getServicePlan).toHaveBeenCalledTimes(1);
    expect(loadWorkspaceSongs).toHaveBeenCalledTimes(1);
    expect(rockGetAvailableRunsheetChannels).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('keeps what the page read for the next open, under the access it was read with', async () => {
    await mockStore.ensureIdentity(4021);
    await open(await link(await page(planOf({ channelId: 2293 })), 2293));
    expect(await kept(2293)).toMatchObject({ channelId: 2293, stamp: PERSON.accessStamp });
  });

  it('keeps nothing to show early when the page was read with other access', async () => {
    await mockStore.ensureIdentity(4021);
    await open(await link(await page(planOf({ channelId: 2293 }), RINA_NARROWED), 2293));
    expect(await kept(2293)).toBeNull();
  });

  it('keeps the page, not an empty place, in what the server renders', () => {
    const html = renderToString(
      <RunsheetStage channelId={2291}>
        <RunsheetArrived>
          <p>Fresh runsheet</p>
        </RunsheetArrived>
      </RunsheetStage>,
    );
    expect(html).toContain('Fresh runsheet');
  });

  it('gives the screen to a page whose server HTML is hydrated while the copy shows, with the rows opened on it', async () => {
    const plan = planOf({ canEdit: false, notes: false });
    await keep(plan);
    const answered = await page(plan);
    const Fresh = () => answered;
    let arrive!: () => void;
    const Late = lazy(() => new Promise<{ default: typeof Fresh }>((resolve) => (arrive = () => resolve({ default: Fresh }))));
    const tree = (Child: ComponentType) =>
      shell(
        <RunsheetStage channelId={2291}>
          <Suspense fallback={<p>Waiting</p>}>
            <Child />
          </Suspense>
        </RunsheetStage>,
      );
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = renderToString(tree(Fresh));
    const recovered = jest.fn();
    await act(async () => {
      const root = hydrateRoot(container, tree(Late), { onRecoverableError: recovered });
      cleanups.push(() => {
        root.unmount();
        container.remove();
      });
    });
    await settle();
    // Two workspaces: the copy, and the server's page waiting behind it. The copy is the first.
    expect(container.querySelectorAll('.v3-ws')).toHaveLength(2);
    fireEvent.click(within(container).getAllByText('Doors Open')[0].closest('button')!);
    await act(async () => arrive());
    await settle();
    expect(container.querySelectorAll('.v3-ws')).toHaveLength(1);
    expect(container.querySelector('.v3-wsbar[data-saved]')).toBeNull();
    expect(row('Doors Open')).toHaveAttribute('aria-expanded', 'true');
    expect(recovered).not.toHaveBeenCalled();
  });
});

describe('a failed read during a running service', () => {
  const failRead = async () => {
    jest.setSystemTime(DURING);
    await keep();
    const view = await open(await link());
    await view.show(await link(await failedPage('Could not load this service plan right now.')));
    return view;
  };
  const rows = () => [...screen.getAllByRole('region', { name: 'Preacher notes' }), screen.getByRole('button', { name: /^Preacher notes/ })];
  const spinning = () => Array.from(document.querySelectorAll('.v3-rs-chip, .v3-ws-loading, .v3-rs-note')).filter((el) => el.querySelector('.v3-spin'));

  it('spins nowhere, and says the preacher notes could not load', async () => {
    await failRead();
    expect(floatNote()).toHaveTextContent('Could not get the latest.');
    expect(spinning()).toEqual([]);
    for (const row of rows()) {
      expect(row).toHaveTextContent('Could not load');
      expect(row).not.toHaveTextContent('Loading');
    }
    // What the spinner took stays taken, so nothing moves.
    expect(chip()!.querySelector('.v3-rs-nospin')).not.toBeNull();
    expect(document.querySelector('.v3-ws-loading .v3-rs-nospin')).not.toBeNull();
  });

  it('goes back to loading while it retries', async () => {
    await keep();
    const copy = (await kept())!;
    const frame = (retrying: boolean) => shell(<SavedRunsheet copy={copy} entry="link" running failed retrying={retrying} />);
    const view = await open(frame(false));
    expect(spinning()).toEqual([]);
    await view.show(frame(true));
    expect(chip()!.querySelector('.v3-spin')).not.toBeNull();
    for (const row of rows()) expect(row).toHaveTextContent('Loading');
    expect(document.querySelector('.v3-ws-loading .v3-spin')).not.toBeNull();
  });

  it('says it is offline when Try again cannot go, and returns to the usual line once online', async () => {
    await failRead();
    const online = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    fireEvent.click(within(floatNote()!).getByRole('button', { name: 'Try again' }));
    expect(mockRefresh).not.toHaveBeenCalled();
    for (const note of [floatNote()!, barNote() as HTMLElement]) {
      expect(note).toHaveAttribute('role', 'status');
      expect(note).toHaveTextContent('You are offline.');
      expect(note).not.toHaveTextContent('Could not get the latest.');
    }
    online.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event('online')));
    expect(floatNote()).toHaveTextContent('Could not get the latest.');
    expect(floatNote()).not.toHaveTextContent('offline');
    fireEvent.click(within(floatNote()!).getByRole('button', { name: 'Try again' }));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });
});

describe('no connection before the service', () => {
  const connection = (online: boolean) => {
    jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
    act(() => void window.dispatchEvent(new Event(online ? 'online' : 'offline')));
  };
  /** The copy, not the loading state behind it, which jsdom does not hide. */
  const copy = () => document.querySelector<HTMLElement>('.v3-ws')!;
  const tryAgain = () => within(barNote() as HTMLElement).getByRole('button', { name: 'Try again' });
  const people: Array<[string, () => ServicePlan]> = [
    ['an editor', () => planOf()],
    ['a viewer', () => planOf({ canEdit: false })],
  ];
  const expectOffline = () => {
    for (const note of [barNote()!, floatNote()!]) {
      expect(note.querySelector('span')!.textContent).toBe(`You are offline. It is from ${formatConfirmed(READ_AT)}.`);
      expect(note).not.toHaveAttribute('data-running');
      // Shown from 900 too, where only the time is left to the header chip.
      expect(note).not.toHaveAttribute('data-narrow');
      expect(within(note as HTMLElement).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    }
    expect(barNote()!.querySelector('.v3-rs-from')!.textContent).toBe(` It is from ${formatConfirmed(READ_AT)}.`);
    expect(chip()).toHaveTextContent(`From ${formatConfirmed(READ_AT)}`);
    expect(copy()).not.toHaveTextContent(/Getting the latest|Loading|You can edit after that/);
    expect(copy().querySelector('.v3-spin')).toBeNull();
    expect(copy()).toHaveTextContent('Could not load');
  };

  it.each(people)('is said to %s when it drops while the runsheet loads, and the read can be tried again once it is back', async (_name, plan) => {
    await keep(plan());
    const view = await open(await link());
    expect(barNote()).toHaveTextContent('Getting the latest.');
    expect(copy().querySelector('.v3-spin')).not.toBeNull();

    connection(false);
    expectOffline();
    // A refresh would leave the app now.
    fireEvent.click(tryAgain());
    expect(mockRefresh).not.toHaveBeenCalled();
    expectOffline();

    connection(true);
    for (const note of [barNote()!, floatNote()!]) {
      expect(note).toHaveTextContent('Could not get the latest.');
      expect(note).not.toHaveTextContent('offline');
      expect(note).not.toHaveAttribute('data-narrow');
    }
    expect(copy().querySelector('.v3-spin')).toBeNull();
    fireEvent.click(tryAgain());
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(barNote()).toHaveTextContent('Getting the latest.');
    expect(chip()!.querySelector('.v3-spin')).not.toBeNull();

    await view.show(await link(await page(plan())));
    expect(barNote()).toBeNull();
    expect(workspaces()).toHaveLength(1);
  });

  it.each(people)('is said to %s from the start, and the read under way still takes the copy’s place', async (_name, plan) => {
    jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    await keep(plan());
    const view = await open(await link());
    expectOffline();
    connection(true);
    await view.show(await link(await page(plan())));
    expect(barNote()).toBeNull();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('keeps the warning of a running service, which says it too', async () => {
    jest.setSystemTime(DURING);
    await keep();
    await open(await link());
    connection(false);
    for (const note of [barNote()!, floatNote()!]) {
      expect(note).toHaveAttribute('data-running');
      expect(note).toHaveTextContent(`Service is running. This copy is from ${formatConfirmed(READ_AT)}. You are offline.`);
    }
    expect(copy().querySelector('.v3-spin')).toBeNull();
    expect(tryAgain()).toBeInTheDocument();
  });
});

describe('a tab that is not being looked at', () => {
  const look = (state: 'hidden' | 'visible') => {
    jest.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
  };

  it.each([
    ['is hidden', () => look('hidden'), () => look('visible')],
    ['is left for another page', () => act(() => void window.dispatchEvent(new Event('pagehide'))), () => act(() => void window.dispatchEvent(new Event('pageshow')))],
  ])('holds no saved copy once it %s, and reads the device again on return', async (_name, away, back) => {
    await keep();
    await open(await link());
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    away();
    // At once: nothing is left on screen for whoever looks at the tab next.
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
    back();
    await settle();
    expect(screen.getByText('Doors Open')).toBeInTheDocument();

    away();
    await act(async () => mockStore.clear());
    back();
    await settle();
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
  });
});

describe('access that changed since this load began', () => {
  const unanswered = new Promise<never>(() => undefined);

  it('takes the saved runsheet away too once Home saw it', async () => {
    await keep();
    mockPath = '/';
    const view = await open(
      shell(
        <HomeStage>
          <HomeArrival day={unanswered} campus="MNL" readAt={READ_AT} stamp={viewerStamp(RINA_NARROWED)} />
        </HomeStage>,
      ),
    );
    mockPath = '/services/2291';
    // Saved again by another tab under the old access: still not for this load.
    await act(async () => keep());
    await view.show(await link());
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
    expect(skeleton()).toBeInTheDocument();
  });

  it('takes it away once another runsheet was read with it', async () => {
    await keep();
    const view = await open(await link(await page(planOf({ channelId: 2293 }), RINA_NARROWED), 2293));
    await act(async () => keep());
    // Away and back, so the next runsheet's stage is a new one, as between two routes.
    await view.show(shell(<p>Elsewhere</p>));
    await view.show(await link());
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
    expect(skeleton()).toBeInTheDocument();
  });
});

// Under 900 the fresh runsheet has a second header bar. The saved one has it from its first frame, for editors
// and viewers alike, so the rows do not move when the fresh one arrives.
describe('the second header bar under 900', () => {
  const bar = () => document.querySelector<HTMLElement>('.v3-ws-top .v3-wsbar');
  const editorPlan = () => planOf();
  const viewerPlan = () => planOf({ canEdit: false, notes: false });

  it.each([
    ['an editor', editorPlan, ' You can edit after that.'],
    ['a viewer', viewerPlan, ''],
  ])('is there for %s in the saved and the fresh state, with no control while saved', async (_name, plan, after) => {
    await keep(plan());
    const view = await open(await link());
    expect(bar()).toHaveAttribute('data-saved');
    expect(bar()!.querySelector('.v3-rs-note-bar')!.textContent).toBe(`From ${formatConfirmed(READ_AT)}. Getting the latest.${after}`);
    // The details toggle changes nothing, and the stylesheet shows it from 1180 only.
    expect(bar()!.querySelectorAll('button:not(.v3-wsbar-det), a[href], input, select')).toHaveLength(0);

    await view.show(await link(await page(plan())));
    expect(bar()).not.toHaveAttribute('data-saved');
    expect(bar()).not.toBeNull();
  });

  it.each([
    ['an editor', editorPlan],
    ['a viewer', viewerPlan],
  ])('holds the running line for %s, with Try again after a failed read and the offline line', async (_name, plan) => {
    jest.setSystemTime(DURING);
    await keep(plan());
    const view = await open(await link());
    expect(bar()).toHaveTextContent(`Service is running. This copy is from ${formatConfirmed(READ_AT)}. Getting the latest.`);
    // Shown from 900 too.
    expect(barNote()).not.toHaveAttribute('data-narrow');
    await view.show(await link(await failedPage('Could not load this service plan right now.')));
    expect(bar()).toHaveTextContent('Could not get the latest.');
    expect(Array.from(bar()!.querySelectorAll('button:not(.v3-wsbar-det)')).map((button) => button.textContent)).toEqual(['Try again']);
    jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    fireEvent.click(within(bar()!).getByRole('button', { name: 'Try again' }));
    expect(bar()).toHaveTextContent('You are offline.');
  });

  /** The selectors that the rules of this `@media` block (or, with none, of the rules outside one) give this display. */
  function shownAs(query: string | null, display: string): string[] {
    const css = fs.readFileSync(path.join(__dirname, '../saved.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    let block: string;
    if (query === null) block = css.slice(0, css.indexOf('@media'));
    else {
      const start = css.indexOf(`@media ${query} {`);
      expect(start).toBeGreaterThanOrEqual(0);
      block = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start));
    }
    return [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((rule) => new RegExp(`display:\\s*${display}\\b`).test(rule[2]))
      .flatMap((rule) => rule[1].split(',').map((selector) => selector.trim()));
  }
  const landscape = '(min-width: 600px) and (max-width: 899px) and (max-height: 560px)';

  it('is never hidden by the stylesheet, and has no floating line beside it', () => {
    for (const query of [null, '(max-width: 899px)', landscape, '(min-width: 900px)']) {
      expect(shownAs(query, 'none').filter((selector) => /\.v3-wsbar\[data-saved\][^>]*$/.test(selector))).toEqual([]);
    }
    expect(shownAs(null, 'none')).toContain('.v3 .v3-rs-note-float');
    expect(shownAs('(max-width: 899px)', 'flex')).toEqual([]);
  });

  it('stays, empty, in phone landscape, where the fresh header is one row and the line floats', () => {
    expect(shownAs(landscape, 'none')).toContain('.v3 .v3-wsbar[data-saved] > .v3-rs-note-bar');
    expect(shownAs(landscape, 'flex')).toContain('.v3 .v3-rs-note-float');
  });

  it('gives the warning the icon\'s room on the narrowest phones, so it stays inside the bar', () => {
    expect(shownAs('(max-width: 379px)', 'none')).toEqual(['.v3 .v3-rs-note-bar[data-running] > svg']);
  });

  it('lifts the reload offer above the round buttons while the copy shows, and above the floating line in landscape', () => {
    const css = fs.readFileSync(path.join(__dirname, '../saved.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const lifts = [...css.matchAll(/\.v3:has\(\.v3-wsbar\[data-saved\]\) \.v3-update \.v3-toast \{\s*bottom: ([^;]+);/g)].map((m) => m[1]);
    expect(lifts).toEqual([
      'calc(var(--s5) + var(--touch) + var(--s3))',
      'calc(var(--tab-h) + env(safe-area-inset-bottom) + var(--touch) + var(--s5))',
      'calc(var(--tab-h) + env(safe-area-inset-bottom) + var(--touch) + var(--s5) + var(--s7) * 2)',
    ]);
    // From 1180 it also keeps left of the side panel.
    expect(css).toMatch(/@media \(min-width: 1180px\) \{\s*\.v3:has\(\.v3-wsbar\[data-saved\]\) \.v3-update \.v3-toast \{\s*right: calc\(var\(--side\) \+ var\(--s5\)\);/);
  });

  it('leaves the time to the header chip from 900, and gives a viewer no line there', async () => {
    expect(shownAs('(min-width: 900px)', 'none')).toEqual(expect.arrayContaining(['.v3 .v3-rs-from', '.v3 .v3-rs-note[data-narrow]']));
    await keep(viewerPlan());
    await open(await link());
    expect(barNote()).toHaveAttribute('data-narrow', 'true');
  });
});

describe('the saved runsheet of the Runsheet tab', () => {
  beforeEach(() => {
    mockPath = '/runsheet';
    window.history.replaceState(null, '', '/runsheet');
  });
  const opened = async (when: Date = BEFORE) => {
    await keep();
    await saveTabService(PERSON, { channelId: 2291, timeZone: 'Asia/Manila' }, when, mockStore);
  };

  it('shows the service the tab opened earlier the same day, without Back', async () => {
    await opened();
    await open(tab());
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    expect(chip()).not.toBeNull();
    expect(screen.queryByRole('link', { name: 'Back to Services' })).not.toBeInTheDocument();
  });

  it('does not show it on another campus day', async () => {
    await opened(new Date('2026-12-12T12:00:00.000Z'));
    await open(tab());
    expect(skeleton()).toBeInTheDocument();
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
  });

  it('does not show it for an address that names another service', async () => {
    window.history.replaceState(null, '', '/runsheet?service=2292');
    await opened();
    await open(tab());
    expect(skeleton()).toBeInTheDocument();
  });

  /** What the content of the tab answers, for one service today. */
  async function content(options: { user?: AuthUser; listed?: boolean; refused?: boolean; listFails?: boolean; planFails?: boolean; name?: string } = {}) {
    const { user = RINA, listed = true, refused = false, listFails = false, planFails = false, name = NAME } = options;
    jest.mocked(rockGetAvailableRunsheetChannels).mockResolvedValue(
      (listFails ? { success: false, error: 'Rock did not respond.' } : { success: true, channels: listed ? [{ id: 2291, name }] : [] }) as never,
    );
    jest.mocked(getServicePlan).mockResolvedValue(
      refused || planFails
        ? { success: false, error: refused ? 'You do not have access to this runsheet.' : 'Could not load this service plan right now.' }
        : { success: true, plan: planOf() },
    );
    return RunsheetTabContent({ user, searchParams: Promise.resolve({}) });
  }

  describe.each([
    ['the list', { listFails: true }],
    ['the plan', { planFails: true }],
  ])('when the read of %s fails', (_name, fails) => {
    it('shows the usual error before the service', async () => {
      await opened();
      const view = await open(tab());
      await view.show(tab(await content(fails)));
      expect(screen.getByRole('alert')).toHaveTextContent('The runsheet could not be loaded.');
      expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
    });

    it('keeps the copy of the running service, with a way to try again', async () => {
      jest.setSystemTime(DURING);
      await opened(DURING);
      const view = await open(tab());
      await view.show(tab(await content(fails)));
      expect(screen.getByText('Doors Open')).toBeInTheDocument();
      expect(floatNote()).toHaveTextContent('Could not get the latest.');
      expect(within(floatNote()!).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });
  });

  it('takes the copy of the running service away when the read that failed has another stamp', async () => {
    jest.setSystemTime(DURING);
    await opened(DURING);
    const view = await open(tab());
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    const bea = { ...RINA, contact: { ...RINA.contact, id: 5150 } } as unknown as AuthUser;
    await view.show(tab(await content({ planFails: true, user: bea })));
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
  });

  it('deletes the copy of a refused service of the day before, with nothing on today', async () => {
    // 00:30 on the 14th: only the 13th's late service can still be running.
    jest.setSystemTime(new Date('2026-12-13T16:30:00.000Z'));
    await keep();
    await saveTabService(PERSON, { channelId: 2291, timeZone: 'Asia/Manila' }, new Date(), mockStore);
    await open(tab(await content({ refused: true, name: 'MNL Sunday Service // December 13, 2026 // 11PM' })));
    expect(screen.getByText('Nothing is scheduled for today.')).toBeInTheDocument();
    expect(await kept()).toBeNull();
  });

  it('keeps a newer copy when an older answer of the tab comes up again', async () => {
    await mockStore.ensureIdentity(4021);
    const newer = { ...planOf(), loadedAt: '2026-12-12T22:59:00.000Z' };
    await keep(newer);
    await mockStore.savePlan(
      { personId: 4021, campus: 'MNL' },
      { channelId: 2291, plan: newer, title: 'Sunday Service', sub: '', songs: {}, confirmedAt: newer.loadedAt, stamp: PERSON.accessStamp },
    );
    await open(tab(await content()));
    expect((await kept())!.confirmedAt).toBe(newer.loadedAt);
    expect(await loadTabService(PERSON, BEFORE, mockStore)).toMatchObject({ channelId: 2291 });
  });

  it('keeps the runsheet it opened, and which one, for the next open', async () => {
    await mockStore.ensureIdentity(4021);
    await open(tab(await content()));
    expect(await kept()).toMatchObject({ channelId: 2291, stamp: PERSON.accessStamp });
    expect((await kept())!.plan).not.toHaveProperty('preacherNotes');
    expect(await loadTabService(PERSON, BEFORE, mockStore)).toMatchObject({ channelId: 2291 });
    expect(getServicePlan).toHaveBeenCalledTimes(1);
    expect(rockGetAvailableRunsheetChannels).toHaveBeenCalledTimes(1);
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it.each(['another service is picked', 'a new campus day starts'])('keeps the address the tab moves to when %s with the editor open (issue 759)', async (how) => {
    const names: Record<number, string> = { 2291: NAME, 2292: NAME.replace('9AM', '11AM') };
    jest.mocked(rockGetAvailableRunsheetChannels).mockResolvedValue({ success: true, channels: Object.entries(names).map(([id, name]) => ({ id: Number(id), name })) } as never);
    jest.mocked(getServicePlan).mockImplementation(async (channelId: number) => ({ success: true, plan: { ...planOf({ channelId }), name: names[channelId] } }));
    window.history.replaceState(null, '', '/runsheet?service=2291');
    const view = await open(tab(await RunsheetTabContent({ user: RINA, searchParams: Promise.resolve({ service: '2291' }) })));
    fireEvent.click(row('Doors Open'));
    fireEvent.click(screen.getAllByRole('button', { name: /^Edit/ })[0]);
    await settle();
    expect(window.history.state).toHaveProperty(OVERLAY_KEY);
    const back = jest.spyOn(window.history, 'back');
    // Next's HistoryUpdater writes the new address as the move commits, before the editor it replaces has gone.
    mockReplace.mockImplementationOnce((href: string) => window.history.replaceState({ __NA: true }, '', href));
    if (how === 'another service is picked') {
      fireEvent.click(screen.getByRole('button', { name: /Choose another service today$/ }));
      fireEvent.click(screen.getByRole('menuitemradio', { checked: false }));
    } else {
      jest.setSystemTime(new Date('2026-12-13T23:00:00.000Z'));
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
    }
    await settle();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    const moved = window.location.href;
    view.unmount();
    await settle();
    expect(back).not.toHaveBeenCalled();
    expect(window.location.href).toBe(moved);
  });

  it.each([
    ['is no longer listed for this person', { listed: false }],
    ['is refused', { refused: true }],
  ])('deletes the copy of a service that %s', async (_name, options) => {
    await opened();
    const view = await open(tab());
    expect(screen.getByText('Doors Open')).toBeInTheDocument();
    await view.show(tab(await content(options)));
    expect(screen.queryByText('Doors Open')).not.toBeInTheDocument();
    expect(await kept()).toBeNull();
  });
});
