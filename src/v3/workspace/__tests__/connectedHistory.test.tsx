/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { fixturePlan } from '@/v3/workspace/fixtures/data';

/* Issue 307: the Timeline's Undo and Redo write fields through the real route's workspace and its save action. */

// A loaded runner can take past the 1 s default for debounced saves to settle.
configure({ asyncUtilTimeout: 4000 });

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/server-actions/v3/plan/saveField', () => ({
  saveField: jest.fn(async (r: { itemId: number; field: string; value: string }) => ({
    status: 'saved',
    itemId: r.itemId,
    field: r.field,
    value: r.value,
    history: { recorded: false, reason: 'unconfigured' },
  })),
}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
// The service actions bind server actions that need a Node runtime; their sheets are not opened here.
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({
  addActivity: jest.fn(),
  moveActivity: jest.fn(),
  duplicateActivity: jest.fn(),
  deleteActivity: jest.fn(),
  restoreActivity: jest.fn(),
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/2291',
}));
jest.mock('@/v3/awareness/client', () => {
  const ok = { success: true, available: true } as const;
  const person = (personId: number, displayName: string) => ({
    channelId: 2291,
    personId,
    displayName,
    mode: 'viewing',
    editingItemId: null,
    lastHeartbeatAt: '',
    expiresAt: '',
  });
  return {
    awarenessClient: {
      heartbeat: jest.fn(async () => ({ ...ok, entry: person(1, 'Mara Santos'), activeUsers: [person(1, 'Mara Santos'), person(2, 'Paolo Reyes')] })),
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


it('takes a field edit back and puts it back through the save action', async () => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  render(
    <ConnectedWorkspace
      plan={fixturePlan({ canEdit: true })}
      title="Sunday Service"
      sub="Manila"
      songs={{}}
      schedule={{ dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' }}
      clock={{ dateKey: '2026-12-13', minutes: 587 }}
    />,
  );
  const flow = screen.getByRole('list', { name: 'Service flow' });
  fireEvent.click(within(flow).getByRole('button', { name: /Sermon/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  const title = within(screen.getByRole('region', { name: 'Edit activity' })).getByLabelText('Title');
  act(() => title.focus());
  fireEvent.change(title, { target: { value: 'Sermon part 3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  const sent = () => jest.mocked(saveField).mock.calls.map(([input]) => input.value);
  await waitFor(() => expect(sent()).toEqual(['Sermon part 3']));

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  });
  await waitFor(() => expect(sent()).toEqual(['Sermon part 3', 'Sermon']));
  expect(flow).not.toHaveTextContent('Sermon part 3');

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
  });
  await waitFor(() => expect(sent()).toEqual(['Sermon part 3', 'Sermon', 'Sermon part 3']));
});
