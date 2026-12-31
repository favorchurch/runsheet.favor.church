/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act } from '@testing-library/react';
import { Suspense, lazy, type ComponentType } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server.node';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { v3GetChannelAwareness, v3HeartbeatPresence, v3LeavePresence } from '@/server-actions/v3/store/awareness';
import { OfflineSupport } from '@/v3/offline/OfflineSupport';
import { OfflineStore, createMemoryArea } from '@/v3/offline/store';
import { AppShell } from '@/v3/shell/AppShell';
import { resetReadAccessForTests } from '@/v3/shell/readAccess';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { serviceSchedule } from '@/v3/live-edit/lifecycle';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import type { AuthUser } from '@/types/AuthUser';
import { RunsheetArrived, RunsheetStage } from '../RunsheetStage';

/*
 * What a direct open of a runsheet asks the server for in the background, counted through hydration with the
 * real workspace and its real hooks (issue 624): a saved copy on screen must not start them twice.
 */
let mockStore: OfflineStore;
const mockList = jest.fn(async () => ({ success: true, services: [] }));
jest.mock('@/v3/offline/store', () => ({ ...jest.requireActual('@/v3/offline/store'), getOfflineStore: async () => mockStore }));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({ listServices: mockList, loadPlan: async () => ({ success: false, error: 'no' }) }) }));
jest.mock('@/server-actions/v3/store/awareness', () => ({
  v3HeartbeatPresence: jest.fn(async () => ({ success: true, available: true, activeUsers: [] })),
  v3GetChannelAwareness: jest.fn(async () => ({ success: true, available: true, awareness: { currentRevision: 0, seenMarker: null } })),
  v3MarkChannelSeen: jest.fn(async () => ({ success: true })),
  v3LeavePresence: jest.fn(async () => ({ success: true })),
  v3PollChannel: jest.fn(),
}));
jest.mock('@/server-actions/v3/store/changeLog', () => ({ v3GetChangeLog: jest.fn(async () => ({ success: true, available: true, entries: [] })) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/server-actions/v3/keyRoles/changeKeyRole', () => ({}));
jest.mock('@/server-actions/v3/keyRoles/getKeyRoleTeam', () => ({}));
jest.mock('@/server-actions/v3/prep/prepStart', () => ({}));
jest.mock('@/server-actions/v3/apply/applyToTarget', () => ({}));
jest.mock('@/server-actions/v3/apply/listApplyTargets', () => ({}));
jest.mock('@/server-actions/v3/apply/readApplyTarget', () => ({}));
jest.mock('@/server-actions/v3/store/restoreAppliedDeletes', () => ({}));
jest.mock('@/server-actions/searchRockPeople', () => ({}));
jest.mock('@/server-actions/rockSearchSongs', () => ({}));
jest.mock('@/server-actions/rockDeleteServiceRunsheet', () => ({}));
jest.mock('@/server-actions/rockDuplicateServiceRunsheet', () => ({}));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/arrival/runsheet/saved.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));
jest.mock('next/navigation', () => ({ usePathname: () => '/services/2291', useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }) }));

const RINA = { contact: { id: 4021, campusId: 1 }, rolesMap: {}, access: { runsheetCampuses: ['MNL'] } } as unknown as AuthUser;
const STAMP = viewerStamp(RINA)!;
const NAME = 'MNL Sunday Service // December 13, 2026 // 9AM';
const PLAN = { ...fixturePlan({ canEdit: true, channelId: 2291, name: NAME }), loadedAt: '2026-12-12T22:41:00.000Z' };

const settle = () =>
  act(async () => {
    for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  });

const cleanups: Array<() => void> = [];
beforeEach(() => {
  jest.useFakeTimers({
    now: new Date('2026-12-12T23:00:00.000Z'),
    doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback'],
  });
  jest.clearAllMocks();
  // Each case is a page load of its own.
  resetReadAccessForTests();
  mockStore = new OfflineStore(createMemoryArea());
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.scrollTo = jest.fn();
  window.scrollBy = jest.fn();
  Element.prototype.scrollIntoView = jest.fn();
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) act(cleanup);
  jest.useRealTimers();
});

/** A direct open: the server's HTML holds the fresh runsheet, and it hydrates after the device was read. */
async function directOpen({ saved }: { saved: boolean }) {
  await mockStore.ensureIdentity(4021);
  if (saved) await mockStore.savePlan({ personId: 4021, campus: 'MNL' }, { channelId: 2291, plan: PLAN, title: 'Sunday Service', sub: '', songs: {}, confirmedAt: PLAN.loadedAt, stamp: STAMP });
  const liveNav = jest.fn(async () => []);
  const schedule = serviceSchedule(NAME);
  const Fresh = () => (
    <RunsheetArrived stamp={STAMP}>
      <ConnectedWorkspace plan={PLAN} title="Sunday Service" sub="" songs={{}} schedule={schedule} clock={readCampusClock(new Date(), schedule.timeZone)} />
    </RunsheetArrived>
  );
  let arrive!: () => void;
  const Late = lazy(() => new Promise<{ default: ComponentType }>((resolve) => (arrive = () => resolve({ default: Fresh }))));
  const tree = (Child: ComponentType) => (
    <AppShell user={{ name: 'Rina Torres', initials: 'RT', campus: 'Manila' }} confirmed={{ personId: 4021, accessStamp: STAMP } as never} homeCampus="MNL" readLiveNav={liveNav}>
      <OfflineSupport personId={4021} />
      <RunsheetStage channelId={2291}>
        <Suspense fallback={<p>Waiting</p>}>
          <Child />
        </Suspense>
      </RunsheetStage>
    </AppShell>
  );
  const container = document.body.appendChild(document.createElement('div'));
  container.innerHTML = renderToString(tree(Fresh));
  let root!: Root;
  await act(async () => {
    root = hydrateRoot(container, tree(Late));
  });
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  await settle();
  expect(container.querySelector('.v3-wsbar[data-saved]') !== null).toBe(saved);
  await act(async () => arrive());
  await settle();
  expect(container.querySelectorAll('.v3-ws')).toHaveLength(1);
  expect(container.querySelector('.v3-wsbar[data-saved]')).toBeNull();
  const count = (action: unknown) => (action as jest.Mock).mock.calls.length;
  return {
    heartbeat: count(v3HeartbeatPresence),
    awareness: count(v3GetChannelAwareness),
    leave: count(v3LeavePresence),
    serviceList: count(mockList),
    liveNav: count(liveNav),
  };
}

describe('the background reads of a direct open', () => {
  it.each([
    ['with no saved copy', false],
    ['behind a saved copy', true],
  ])('start once %s', async (_name, saved) => {
    const { liveNav, ...calls } = await directOpen({ saved });
    expect(calls).toEqual({ heartbeat: 1, awareness: 1, leave: 0, serviceList: 1 });
    // The shell's live read: one for the home campus, one for the service on screen, as without a copy.
    expect(liveNav).toBe(2);
  });
});
