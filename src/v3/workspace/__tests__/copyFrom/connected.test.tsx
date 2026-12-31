/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import { deleteActivity, restoreActivity } from '@/server-actions/v3/plan/activities';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { copyFromServer, type CopyFromServer } from '@/v3/actions/fixtures/copyFromServer';
import { COPY_FROM, contents, copyIn, press, toastUndo } from '@/v3/actions/fixtures/copyFromHarness';
import { setCell, setupHistoryTests, toBulk } from '@/v3/workspace/__fixtures__/sharedHistory';
import type { ApplyController } from '@/v3/apply/controller';
import { ConnectedWorkspace } from '../../ConnectedWorkspace';

/* Issue 543 A on the real route's wiring: what Undo calls, and what the menu is told. */

let mockServer: CopyFromServer;
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => mockServer.api }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
jest.mock('@/server-actions/v3/plan/saveField', () => ({ saveField: jest.fn() }));
jest.mock('@/server-actions/v3/plan/activities', () => ({ deleteActivity: jest.fn(), restoreActivity: jest.fn() }));
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => ({ toast: null, others: [], editing: {} }) }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));
// A reload of the route reads the plan again.
let mockReload = () => {};
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: jest.fn(), refresh: () => mockReload(), replace: jest.fn(), push: jest.fn() }),
  usePathname: () => '/services/2291',
}));
jest.mock('@/v3/prep/connected', () => ({ connectPrep: () => ({}) }));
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
setupHistoryTests();

const SCHEDULE = { dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' };
const CLOCK = { dateKey: '2026-12-13', minutes: 7 * 60 };

function open() {
  mockServer = copyFromServer();
  jest.mocked(getServicePlan).mockImplementation(async () => ({ success: true, plan: mockServer.plan() }));
  jest.mocked(saveField).mockImplementation(async ({ channelId: _channel, ...request }) => mockServer.client.save({ ...request, baseValue: request.baseValue ?? '', restoring: true }));
  jest.mocked(deleteActivity).mockImplementation(async ({ itemId, baseFields }) => mockServer.client.remove(itemId, baseFields));
  jest.mocked(restoreActivity).mockImplementation(async ({ snapshot, requestKey }) => mockServer.client.restore({ snapshot, requestKey: requestKey! }));
  const page = () => <ConnectedWorkspace plan={mockServer.plan()} title="Sunday Service" sub="Sun 13 Dec" songs={{}} schedule={SCHEDULE} clock={CLOCK} />;
  const view = render(page());
  mockReload = () => view.rerender(page());
  return mockServer;
}

it('takes a copy back through the plain server actions, and offers none of it to the other services', async () => {
  const server = open();
  const before = contents(server);
  await copyIn(['Fast Songs', 'Baptism Video'], [], 'More actions');
  await toastUndo('1 added at the end, 1 updated.');
  await waitFor(() => expect(contents(server)).toEqual(before));
  expect(deleteActivity).toHaveBeenCalledWith({ channelId: 2291, itemId: 5000, baseFields: expect.objectContaining({ ACTIVITYTITLE: expect.stringContaining('Baptism Video'), DURATION: '4' }) });
  expect(saveField).toHaveBeenCalledWith(expect.objectContaining({ channelId: 2291, field: 'SONGITEMID', value: '', baseValue: '7', restoring: true }));
  // Apply lists what was changed here for the day's other services: taking a copy back is not that.
  expect(mockApplies.at(-1)!.getSnapshot().rows).toEqual([]);
});

it('tells the menu when changes wait for Save', async () => {
  open();
  toBulk();
  await setCell('Duration, MC1', '9');
  await press(screen.getByRole('button', { name: 'More actions' }));
  expect(screen.getByRole('menuitem', { name: `${COPY_FROM} Save first` })).toHaveAttribute('aria-disabled', 'true');
});
