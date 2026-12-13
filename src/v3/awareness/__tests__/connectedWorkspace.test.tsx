/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { fixturePlan } from '@/v3/workspace/fixtures/data';

// The real route's header carries T12's presence and T11's layout switch side by side.
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/server-actions/v3/plan/activities', () => ({
  addActivity: jest.fn(),
  moveActivity: jest.fn(),
  duplicateActivity: jest.fn(),
  deleteActivity: jest.fn(),
  restoreActivity: jest.fn(),
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn() }),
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

it('shows who else is on the service next to the Timeline / Bulk edit switch', async () => {
  render(<ConnectedWorkspace plan={fixturePlan({ canEdit: true })} title="Sunday Service" sub="Sun 13 Dec" songs={{}} />);
  const presence = await screen.findByRole('group', { name: 'Also on this service' });
  expect(within(presence).getByText('PR')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Bulk edit' })).toBeInTheDocument();
  expect(presence.closest('.v3-svc-tools')).toBe(document.querySelector('.v3-ed-switch')?.closest('.v3-svc-tools'));
});
