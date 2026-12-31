/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import RunsheetTabPage from '@/app/(v3)/runsheet/page';
import ServiceWorkspacePage from '@/app/(v3)/services/[channelId]/page';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { addActivity } from '@/server-actions/v3/plan/activities';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { saveDraft } from '@/server-actions/v3/plan/saveDraft';
import type { ApplyController } from '@/v3/apply/controller';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { requireV3User } from '@/v3/signin/gate';
import { fixturePlan } from '../fixtures/data';
import { loadWorkspaceSongs } from '../loadSongs';

/* Runsheet 542: a workspace with no draft host has nowhere to Save to, so both real routes must give it one. */

jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
// What the workspace was given as its draft host, and the Apply list of the route.
const mockHosts: Array<DraftHost | undefined> = [];
jest.mock('@/v3/workspace/cardsDraft/useCardsDraft', () => {
  const real = jest.requireActual('@/v3/workspace/cardsDraft/useCardsDraft');
  return {
    ...real,
    useCardsDraft: (options: { host: DraftHost | undefined }) => {
      mockHosts.push(options.host);
      return real.useCardsDraft(options);
    },
  };
});
const mockApplies: ApplyController[] = [];
jest.mock('@/v3/apply/useApply', () => {
  const real = jest.requireActual('@/v3/apply/useApply');
  return {
    ...real,
    useApplyController: (...args: unknown[]) => {
      const apply = real.useApplyController(...args);
      mockApplies.push(apply);
      return apply;
    },
  };
});
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
// The pages check ids with the shared Rock int4 rule; its module also loads the Rock session, which jsdom cannot.
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({
  PG_INT4_MAX: 2_147_483_647,
  isValidChannelId: (id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647,
}));
jest.mock('@/server-actions/v3/plan/activities', () => ({ addActivity: jest.fn() }));
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({
  saveDraft: jest.fn(async (input: { newRows: Array<{ clientId: string }> }) => ({
    status: 'saved',
    items: input.newRows.map((row) => ({ target: { kind: 'row', clientId: row.clientId }, state: 'stored' })),
    conflicts: [],
    newIds: Object.fromEntries(input.newRows.map((row, index) => [row.clientId, 500 + index])),
    changes: [],
    history: { recorded: true },
  })),
}));
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels', () => ({ rockGetAvailableRunsheetChannels: jest.fn() }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/workspace/loadSongs', () => ({ loadWorkspaceSongs: jest.fn() }));
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => ({ toast: null, others: [], editing: {} }) }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn(), replace: jest.fn(), push: jest.fn() }),
  usePathname: () => '/runsheet',
}));

const NAME = 'MNL Sunday Service // December 13, 2026 // 9AM';

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  // 4 AM in Manila on the day of the service: hours before it runs, so it opens for editing.
  jest.useFakeTimers({ now: new Date('2026-12-12T20:00:00Z') });
  jest.mocked(rockGetAvailableRunsheetChannels).mockResolvedValue({ success: true, channels: [{ id: 2291, name: NAME, time: '9AM' }] });
  jest.mocked(getServicePlan).mockResolvedValue({ success: true, plan: { ...fixturePlan({ canEdit: true }), channelId: 2291, name: NAME } });
  jest.mocked(loadWorkspaceSongs).mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const settle = () => act(() => jest.advanceTimersByTimeAsync(2_000));

async function servicePage() {
  return ServiceWorkspacePage({ params: Promise.resolve({ channelId: '2291' }) });
}

async function runsheetPage() {
  const page = await RunsheetTabPage({ searchParams: Promise.resolve({}) });
  const content = page.props.children;
  return content.type(content.props);
}

it.each([
  ['/services, for a person with a device copy', servicePage, { contact: { id: 7, campusId: 1 } }],
  ['/services, for a person with no id', servicePage, {}],
  ['/runsheet', runsheetPage, { contact: { id: 7, campusId: 1 } }],
])('%s passes a draft host: Save reaches the server once', async (_route, page, user) => {
  jest.mocked(requireV3User).mockResolvedValue(user as never);
  render(await page());
  await settle();
  // A removed activity brought back in the draft leaves this route's Apply list at Save.
  expect(mockHosts.at(-1)!.broughtBack).toBe(mockApplies.at(-1)!.broughtBack);
  fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
  await settle();
  expect(saveDraft).not.toHaveBeenCalled();
  fireEvent.click(within(document.querySelector<HTMLElement>('.v3-ed')!).getByRole('button', { name: 'Save' }));
  await settle();
  expect(saveDraft).toHaveBeenCalledTimes(1);
  expect(addActivity).not.toHaveBeenCalled();
});
