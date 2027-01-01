/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { AppShell } from '@/v3/shell/AppShell';
import { loadAgain } from '@/v3/shell/loadAgain';
import { newLoadForTests, resetReadAccessForTests } from '@/v3/shell/readAccess';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { DEVICE_TURN_KEY } from '../deviceTurn';
import { OfflinePage } from '../OfflinePage';
import { createMemoryArea, getOfflineStore, OfflineStore } from '../store';

let mockPath = '/offline';
jest.mock('next/navigation', () => ({ usePathname: () => mockPath, useRouter: () => ({ refresh: jest.fn() }) }));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('../styles', () => ({}));
jest.mock('../store', () => ({ ...jest.requireActual('../store'), getOfflineStore: jest.fn() }));
jest.mock('@/v3/shell/loadAgain', () => ({ loadAgain: jest.fn() }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));

afterEach(() => void jest.restoreAllMocks());

/* Issue 647: the offline page in the app's shell, whose kept HTML confirms nobody. */
it.each(['/services/2291', '/offline'])('mounts no page at %s once access has ended, waits for a connection, and reads the device at the next load', async (address) => {
  resetReadAccessForTests();
  mockPath = address;
  const person = { personId: 4021, campus: 'MNL' };
  const plan = fixturePlan({ canEdit: true, channelId: 2291, name: 'MNL Sunday Service // December 13, 2026 // 9AM' });
  const store = new OfflineStore(createMemoryArea());
  await store.ensureIdentity(person.personId);
  await store.savePlan(person, { channelId: 2291, plan, title: 'Sunday Service', sub: 'Manila', songs: {}, confirmedAt: plan.loadedAt });
  jest.mocked(getOfflineStore).mockResolvedValue(store);
  window.history.replaceState(null, '', address);
  global.fetch = jest.fn(async () => ({ ok: false })) as unknown as typeof fetch;
  const online = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
  const page = () => (
    <AppShell user={{ name: 'Rina Torres', initials: 'RT', campus: 'Manila' }} readAt="2026-12-12T22:00:00.000Z">
      <OfflinePage />
    </AppShell>
  );
  const view = render(page());
  expect((await screen.findAllByText(/Sunday Service/)).length).toBeGreaterThan(0);

  window.localStorage.setItem(DEVICE_TURN_KEY, '1-x');
  act(() => void window.dispatchEvent(new Event('focus')));
  expect(screen.queryByText(/Sunday Service/)).toBeNull();
  expect(screen.queryByText('Rina Torres')).toBeNull();
  expect(view.container.querySelector('.v3-off-page')).toBeNull();
  expect(loadAgain).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  act(() => void window.dispatchEvent(new Event('online')));
  expect(loadAgain).toHaveBeenCalledTimes(1);
  jest.mocked(loadAgain).mockClear();

  // Loaded afresh without a connection, also by a clock that is behind the turn: the copies of who owns the device.
  view.unmount();
  newLoadForTests();
  online.mockReturnValue(false);
  window.localStorage.setItem(DEVICE_TURN_KEY, `${(Date.now() + 3_600_000).toString(36)}-x`);
  render(page());
  expect((await screen.findAllByText(/Sunday Service/)).length).toBeGreaterThan(0);
  expect(loadAgain).not.toHaveBeenCalled();
});
