/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { fixturePlan } from '@/v3/workspace/fixtures/data';

// The real route's workspace bar carries T12's presence beside the Timeline / Bulk edit switch.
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
  useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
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

it('shows who else is on the service in the workspace bar, next to the Timeline / Bulk edit switch', async () => {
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
  const presence = await screen.findByRole('group', { name: 'Also on this service' }, { timeout: 10_000 });
  expect(within(presence).getByText('PR')).toBeInTheDocument();
  const bar = presence.closest('.v3-wsbar');
  expect(bar).not.toBeNull();
  expect(within(bar as HTMLElement).getByRole('button', { name: 'Table' })).toBeInTheDocument();
});
