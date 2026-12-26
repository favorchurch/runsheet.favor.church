/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { SaveCancelProvider } from '@/v3/draft/switch';
import { awarenessClient } from '@/v3/awareness/client';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { openEditorOn } from '@/v3/workspace/__fixtures__/cardsDraft';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';

// Runsheet 542: others see "is editing" for a row they have, and nothing of a row that is only in a draft.
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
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

const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 100)));
/** The page comes to the front, which sends a heartbeat at once. */
const beat = async () => {
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  await tick();
};
const last = () => jest.mocked(awarenessClient.heartbeat).mock.calls.at(-1)![0].editingItemId;

it('tells others about a row they have, and never about a new one that is only in the draft', async () => {
  render(
    <SaveCancelProvider value>
      <ConnectedWorkspace
        plan={fixturePlan({ canEdit: true })}
        title="Sunday Service"
        sub="Manila"
        songs={{}}
        schedule={{ dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' }}
        clock={{ dateKey: '2026-12-13', minutes: 587 }}
      />
    </SaveCancelProvider>,
  );
  await tick();
  openEditorOn('MC2');
  await tick();
  await beat();
  expect(last()).toBe(ACT.mc2);

  fireEvent.click(screen.getAllByRole('button', { name: 'Add activity' })[0]);
  expect(await screen.findByRole('heading', { name: 'New activity' })).toBeInTheDocument();
  await tick();
  const sent = jest.mocked(awarenessClient.heartbeat).mock.calls.length;
  await beat();
  expect(jest.mocked(awarenessClient.heartbeat).mock.calls.length).toBeGreaterThan(sent);
  expect(last()).toBeNull();
});
