/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { V3ChangeLogEntry } from '@/lib/v3/store/types';
import { serverApplyClient } from '@/v3/apply/client';
import { awarenessClient } from '@/v3/awareness/client';
import { historyClient } from '@/v3/history/client';
import { OVERLAY_KEY } from '@/v3/ui/overlayHistory';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { fixturePlan } from '@/v3/workspace/fixtures/data';

/* Issue 309: the reset on the real route's workspace, its server calls answered by a made-up server. The reset's own
 * modules are read in each test, so one that is missing fails the test and not the file. */
const modules = () => ({ ...jest.requireActual('@/v3/reset/fixtures/fakeServer'), ...jest.requireActual('@/v3/reset/fixtures/rows') });

configure({ asyncUtilTimeout: 8000 });

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/reset/client', () => ({ connectReset: jest.fn() }), { virtual: true });
jest.mock('@/v3/apply/client', () => ({ serverApplyClient: { list: jest.fn(), read: jest.fn(), apply: jest.fn(), phase: jest.fn() } }));
jest.mock('@/v3/history/client', () => ({ historyClient: { listChanges: jest.fn(), saveField: jest.fn() } }));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({
  saveDraft: jest.fn(async (input) => jest.requireActual('@/v3/bulk/__fixtures__/harness').storedChanges(input)),
}));
const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: jest.fn(), refresh: mockRefresh, push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/2291',
}));
jest.mock('@/v3/awareness/client', () => {
  const ok = { success: true, available: true } as const;
  const mara = { channelId: 2291, personId: 1, displayName: 'Mara Santos', mode: 'viewing', editingItemId: null, lastHeartbeatAt: '', expiresAt: '' };
  return {
    awarenessClient: {
      heartbeat: jest.fn(async () => ({ ...ok, entry: mara, activeUsers: [mara] })),
      getAwareness: jest.fn(async () => ({ ...ok, awareness: { channelId: 2291, currentRevision: 0, activeUsers: [], seenMarker: null, seenMarkers: [], hasUnseenChanges: false } })),
      getChanges: jest.fn(async () => ({ ...ok, currentRevision: 0, entries: [] })),
      markSeen: jest.fn(async () => ({ ...ok, seenMarker: null })),
      leave: jest.fn(async () => ({ ...ok, entry: null })),
    },
  };
});

const SCHEDULE = { dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' };

function show({ canEdit = true, template = false, identity = false, ...options }: { next?: 'stop'; canEdit?: boolean; identity?: boolean; template?: never | boolean } = {}) {
  const plan = fixturePlan({ canEdit });
  const { fakeResetServer, readAt, templateRows } = modules();
  const server = fakeResetServer({ rows: plan.activities, ...options, template: { name: 'Sunday Service', rows: templateRows(plan.activities[0]) } });
  jest.requireMock('@/v3/reset/client').connectReset.mockReturnValue(server.client);
  jest.mocked(historyClient.listChanges).mockImplementation(async () => ({ success: true, available: true, currentRevision: 9, entries: [...server.entries(), OLDER] }));
  const schedule = template ? { ...SCHEDULE, dateKey: null, template: true } : SCHEDULE;
  const person = { personId: 7, campus: 'Manila' };
  let reads = 0;
  const page = () => (
    <ConnectedWorkspace plan={{ ...plan, loadedAt: readAt(plan.loadedAt, reads), activities: server.rows() }} title="Sunday Service" sub="Manila" songs={{}} schedule={schedule} clock={{ dateKey: '2026-12-13', minutes: 587 }} identity={identity ? (person as never) : undefined} />
  );
  const view = render(page());
  mockRefresh.mockImplementation(() => {
    reads += 1;
    view.rerender(page());
  });
  return { server, view, page };
}
const OLDER: V3ChangeLogEntry = { id: 1, channelId: 2291, revision: 5, entryIndex: 0, actorPersonId: 1, actorDisplayName: 'Paolo Reyes', changedAt: '2026-12-12T23:48:00.000Z', itemId: null, fieldKey: 'activity', beforeValue: null, afterValue: null, summary: 'Created from template.' };

const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const menu = async (item: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: item }));
};
const reset = async () => {
  await pause(1200);
  await menu(/^Reset to template/);
  const sheet = await screen.findByRole('dialog', { name: 'Reset to template?' });
  await within(sheet).findByText('Replaced');
  fireEvent.click(within(sheet).getByRole('button', { name: 'Reset to template' }));
};
const rows = () => screen.getByRole('list', { name: 'Service flow' }).querySelectorAll(':scope > li .v3-act-title').length;

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(async () => {
  cleanup();
  await waitFor(() => expect(window.history.state?.[OVERLAY_KEY]).toBeUndefined());
  await pause(30);
});

it.each([
  ['the Runsheet tab’s workspace', false],
  ['a service link’s workspace, which also works offline', true],
])('%s resets, reads the plan again and offers nothing to the day’s other services', async (_name, identity) => {
  show({ identity });
  await reset();
  await screen.findByText('Reset to Sunday Service.');
  await waitFor(() => expect(rows()).toBe(18));
  expect(mockRefresh).toHaveBeenCalled();
  expect(serverApplyClient.list).not.toHaveBeenCalled();
});

it('takes away what the Apply line still offered, as it names activities that are gone', async () => {
  jest.mocked(serverApplyClient.list).mockResolvedValue({ success: true, targets: [{ channelId: 2292, name: 'S // 11AM', time: '11AM' }] });
  show();
  const flow = screen.getByRole('list', { name: 'Service flow' });
  fireEvent.click(within(flow).getByRole('button', { name: /Sermon/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  const editor = screen.getByRole('region', { name: 'Edit activity' });
  fireEvent.change(within(editor).getByLabelText('Title'), { target: { value: 'Sermon part 3' } });
  await act(async () => void fireEvent.click(within(editor).getByRole('button', { name: 'Save' })));
  const line = () => document.querySelector('.v3-ap-line');
  await waitFor(() => expect(line()).toHaveTextContent('to the 11AM service'));
  await reset();
  await screen.findByText('Reset to Sunday Service.');
  await waitFor(() => expect(line()).toBeNull());
});

it('Restore on the version before the reset puts the runsheet back', async () => {
  const { server } = show();
  await reset();
  await screen.findByText('Reset to Sunday Service.');
  await pause(50);
  await menu(/^Version history/);
  fireEvent.click(await screen.findByRole('button', { name: /^Restore the version/ }));
  const confirm = await screen.findByRole('dialog', { name: 'Restore this version?' });
  await within(confirm).findByText(/All 13 activities come back as they were/);
  fireEvent.click(within(confirm).getByRole('button', { name: 'Restore version' }));
  await screen.findByText(/^Restored the version from/);
  expect(server.rows()).toHaveLength(13);
  await waitFor(() => expect(rows()).toBe(13));
  expect(historyClient.saveField).not.toHaveBeenCalled();
  await pause(50);
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Version history' })).getByRole('button', { name: 'Close' }));
  expect(serverApplyClient.list).not.toHaveBeenCalled();
});

it('opens on a reset that stopped on another device', async () => {
  const plan = fixturePlan({ canEdit: true });
  const { server, view } = show({ next: 'stop' });
  view.unmount();
  const started = await server.client.start({ requestKey: 'another-device', seen: (await server.client.read() as { seen: string }).seen });
  if (started.status !== 'started') throw new Error('It did not start.');
  await server.client.step(started.revision);
  await server.client.step(started.revision);
  render(<ConnectedWorkspace plan={plan} title="Sunday Service" sub="Manila" songs={{}} schedule={SCHEDULE} clock={{ dateKey: '2026-12-13', minutes: 587 }} />);
  expect(await screen.findByRole('dialog', { name: 'Reset stopped part way' })).toHaveTextContent('Rock stopped answering.');
});

it('follows a reset someone else has only just begun, and reads the runsheet again when it was a short one', async () => {
  const { server } = show();
  await pause(1200);
  // Nothing is written yet at the first look, and all is over by the second.
  const look = jest.spyOn(server.client, 'readOpen').mockResolvedValue({ status: 'none' });
  const theirs: V3ChangeLogEntry = { ...OLDER, id: 2, revision: 6, actorPersonId: 2, fieldKey: 'reset-point', summary: 'Reset to template "Sunday Service".' };
  jest.mocked(awarenessClient.getChanges).mockResolvedValue({ success: true, available: true, currentRevision: 6, entries: [theirs] });
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await waitFor(() => expect(look).toHaveBeenCalledTimes(1));
  const refreshed = mockRefresh.mock.calls.length;
  await waitFor(() => expect(look).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(mockRefresh.mock.calls.length).toBeGreaterThan(refreshed));
});

it.each([
  ['a viewer', { canEdit: false }],
  ['a template', { template: true as never }],
])('asks the server nothing for %s', async (_who, options) => {
  const { server } = show(options);
  const calls = [jest.spyOn(server.client, 'readOpen'), jest.spyOn(server.client, 'read')];
  await pause(1200);
  for (const call of calls) expect(call).not.toHaveBeenCalled();
});
