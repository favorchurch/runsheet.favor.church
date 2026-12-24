/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { applyToTarget } from '@/server-actions/v3/apply/applyToTarget';
import { listApplyTargets } from '@/server-actions/v3/apply/listApplyTargets';
import { addActivity, deleteActivity, restoreActivity } from '@/server-actions/v3/plan/activities';
import { applyOfflineBatch } from '@/server-actions/v3/plan/applyOfflineBatch';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { ConnectedWorkspace, type ConnectedWorkspaceProps } from '@/v3/workspace/ConnectedWorkspace';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';

/* Issue 308: the signed-in route (which also works offline) and the activity actions reach the line. */

configure({ asyncUtilTimeout: 8000 });
jest.setTimeout(120_000);

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/server-actions/v3/plan/saveField', () => ({ saveField: jest.fn() }));
jest.mock('@/server-actions/v3/plan/applyOfflineBatch', () => ({ applyOfflineBatch: jest.fn() }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
jest.mock('@/server-actions/v3/plan/activities', () => ({
  addActivity: jest.fn(),
  moveActivity: jest.fn(),
  duplicateActivity: jest.fn(),
  deleteActivity: jest.fn(),
  restoreActivity: jest.fn(),
}));
jest.mock('@/server-actions/v3/apply/listApplyTargets', () => ({ listApplyTargets: jest.fn() }));
jest.mock('@/server-actions/v3/apply/readApplyTarget', () => ({
  readApplyTarget: jest.fn(async ({ changes }: { changes: { id: string; itemId: number }[] }) => ({
    success: true,
    fits: changes.map((change) => ({ id: change.id, fit: 'ready', targetItemId: change.itemId, seen: '' })),
  })),
}));
jest.mock('@/server-actions/v3/apply/applyToTarget', () => ({ applyToTarget: jest.fn() }));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/2291',
}));
jest.mock('@/v3/awareness/client', () => {
  const ok = { success: true, available: true } as const;
  return {
    awarenessClient: {
      heartbeat: jest.fn(async () => ({ ...ok, entry: null, activeUsers: [] })),
      getAwareness: jest.fn(async () => ({
        ...ok,
        awareness: { channelId: 2291, currentRevision: 0, activeUsers: [], seenMarker: null, seenMarkers: [], hasUnseenChanges: false },
      })),
      getChanges: jest.fn(async () => ({ ...ok, currentRevision: 0, entries: [] })),
      markSeen: jest.fn(async () => ({ ...ok, seenMarker: null })),
      leave: jest.fn(async () => ({ ...ok, entry: null })),
    },
  };
});

const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const PLAN = fixturePlan({ canEdit: true });
const PROPS: ConnectedWorkspaceProps = {
  plan: PLAN,
  title: 'Sunday Service',
  sub: 'Manila',
  songs: {},
  schedule: { dateKey: '2027-03-07', timeZone: 'Asia/Manila', campusName: 'Manila' },
  clock: { dateKey: '2026-12-13', minutes: 587 },
  identity: { personId: 4021, campus: 'MNL' },
};

beforeEach(() => {
  window.localStorage.clear();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.mocked(listApplyTargets).mockReset().mockResolvedValue({ success: true, targets: [{ channelId: 2292, name: 'S // 11AM', time: '11AM' }] });
  jest.mocked(getServicePlan).mockReset().mockResolvedValue({ success: true, plan: PLAN });
  jest.mocked(saveField)
    .mockReset()
    .mockImplementation(async (r) => ({ status: 'saved', itemId: r.itemId, field: r.field, value: r.value, history: HISTORY }));
  jest.mocked(applyOfflineBatch)
    .mockReset()
    .mockImplementation(async ({ ops }) => ({
      success: true,
      results: ops.map((op) => ({
        opId: op.opId,
        result: op.kind === 'saveField' ? { status: 'saved', itemId: op.itemId as number, field: op.field, value: op.value, history: HISTORY } : { status: 'saved', itemId: 1, history: HISTORY },
      })),
    }));
});

const line = () => document.querySelector<HTMLElement>('.v3-ap-line');
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
const button = (name: string, scope: ParentNode = document.body) =>
  [...scope.querySelectorAll('button')].find((one) => (one.getAttribute('aria-label') ?? one.textContent ?? '').trim() === name)!;
const row = (id: number) => document.querySelector<HTMLElement>(`[data-flip="a${id}"]`)!;

/** Opens the activity in the editor and types a new title, without closing it. */
function retitle(itemId: number, to: string) {
  fireEvent.click(row(itemId).querySelector('button[aria-expanded]')!);
  fireEvent.click(button('Edit', row(itemId)));
  const title = screen.getByLabelText('Title');
  act(() => title.focus());
  fireEvent.change(title, { target: { value: to } });
  fireEvent.click(button('Done'));
}

it('offers a save made on the signed-in route', async () => {
  render(<ConnectedWorkspace {...PROPS} />);
  await settle();
  retitle(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).toHaveTextContent('Apply this change to the 11AM service'));
  expect(saveField).toHaveBeenCalled();
});

it('offers an edit made offline only once the reconnect batch confirms it', async () => {
  const online = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
  render(<ConnectedWorkspace {...PROPS} />);
  await settle();
  online.mockReturnValue(false);
  act(() => void window.dispatchEvent(new Event('offline')));
  await settle();
  retitle(ACT.sermon, 'Sermon part 3');
  await settle();
  expect(listApplyTargets).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  act(() => void window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(applyOfflineBatch).toHaveBeenCalled());
  await waitFor(() => expect(line()).toHaveTextContent('Apply this change to the 11AM service'));
  online.mockRestore();
});

// The signed-in route takes its actions from the offline server bindings, the other from the workspace's own.
const ROUTES: [string, ConnectedWorkspaceProps['identity']][] = [
  ['signed in', PROPS.identity],
  ['without an identity', undefined],
];

it.each(ROUTES)('lists a delete made %s, and takes it off when undone', async (_route, identity) => {
  jest.mocked(deleteActivity).mockResolvedValue({
    status: 'saved',
    itemId: ACT.justAMinute,
    history: HISTORY,
    restore: { title: 'Just A Minute', durationMinutes: 1, songItemId: null, attributeValues: {}, afterItemId: ACT.mc2, position: 7 },
  });
  jest.mocked(restoreActivity).mockResolvedValue({ status: 'saved', itemId: 500, history: HISTORY });
  render(<ConnectedWorkspace {...PROPS} identity={identity} />);
  await settle();
  fireEvent.click(row(ACT.justAMinute).querySelector('button[aria-expanded]')!);
  fireEvent.click(row(ACT.justAMinute).querySelector<HTMLElement>('[data-action="delete"]')!);
  const confirm = button('Delete activity');
  if (confirm) fireEvent.click(confirm);
  await waitFor(() => expect(line()).toHaveTextContent('Apply this change'));
  await act(async () => {
    fireEvent.click(button('Undo'));
  });
  await waitFor(() => expect(line()).toBeNull());
});

it.each(ROUTES)('counts an activity added %s without listing it', async (_route, identity) => {
  jest.mocked(addActivity).mockResolvedValue({ status: 'saved', itemId: 900, history: HISTORY });
  render(<ConnectedWorkspace {...PROPS} identity={identity} />);
  await settle();
  await act(async () => {
    fireEvent.click(button('Add activity'));
  });
  await waitFor(() => expect(addActivity).toHaveBeenCalled());
  await settle();
  expect(line()).toBeNull();

  // The new row's editor is open: close it, then make a change that is listed.
  const done = button('Done');
  if (done) fireEvent.click(done);
  retitle(ACT.sermon, 'Sermon part 3');
  await waitFor(() => expect(line()).toHaveTextContent('Apply this change'));
  fireEvent.click(button('Review'));
  await waitFor(() => expect(document.body).toHaveTextContent('1 added activity not listed.'));
  expect(applyToTarget).not.toHaveBeenCalled();
});
