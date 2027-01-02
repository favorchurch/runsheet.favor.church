/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { dayBar, pressCompare } from '@/v3/actions/__fixtures__/compareMenu';
import { sourcePlan } from '@/v3/actions/fixtures/data';
import { ConnectedWorkspace } from '../ConnectedWorkspace';

/* Runsheet 542: the other service's editor is loaded on first use, which can fail. */

// Long waits: the first load of the editor's modules can be slow on a busy machine.
configure({ asyncUtilTimeout: 15_000 });
jest.setTimeout(60_000);
/** The first load fails, as on a dropped connection or after a release. */
let mockFails = 1;
jest.mock(
  '../otherEditor/OtherEditor',
  () => {
    if (mockFails-- > 0) throw new Error('Loading chunk failed.');
    return jest.requireActual('../otherEditor/OtherEditor');
  },
  // A virtual mock is keyed by the path as written, which a worker that has already loaded the file does not use.
  // Virtual only where there is no such file, so that the suite still loads there and fails as a test.
  { virtual: !jest.requireActual('fs').existsSync(jest.requireActual('path').join(__dirname, '../otherEditor/OtherEditor.tsx')) },
);
const mockPush = jest.fn();
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({ saveDraft: jest.fn() }));
jest.mock('@/server-actions/v3/plan/saveField', () => ({ saveField: jest.fn() }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/v3/actions/connected', () => ({
  connectServiceActions: () => {
    const api = jest.requireActual('@/v3/actions/fixtures/data').fixtureServiceApi();
    return api;
  },
}));
jest.mock('next/navigation', () => {
  const router = { prefetch: jest.fn(), refresh: jest.fn(), replace: jest.fn(), push: (href: string) => mockPush(href) };
  return { useRouter: () => router, usePathname: () => '/services/2291' };
});
jest.mock('@/v3/awareness/client', () => {
  const none = async () => ({ success: true, available: false });
  return { awarenessClient: { getAwareness: none, getChanges: none, heartbeat: none, markSeen: none, leave: none } };
});

const time = () => document.querySelector<HTMLElement>('[data-cmp-return^="at:2292:"]');

it("goes to the service's page when the editor cannot be loaded, keeps the screen, and loads it the next time", async () => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  window.history.replaceState(null, '', '/services/2291');
  render(
    <ConnectedWorkspace
      plan={sourcePlan()}
      title="Sunday Service"
      sub="Manila"
      songs={{}}
      schedule={{ dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' }}
      clock={{ dateKey: '2026-12-13', minutes: 587 }}
    />,
  );
  await dayBar();
  pressCompare('11AM');
  await waitFor(() => expect(time()).not.toBeNull());
  // Awaited: a load that starts inside a plain act is not always taken up again.
  await act(async () => void fireEvent.click(time()!));
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/services\/2292\?activity=/)));
  expect(screen.getByRole('table')).toBeInTheDocument();
  await act(async () => void fireEvent.click(time()!));
  await waitFor(() => expect(document.querySelector('.v3-ed h2')).toHaveTextContent('Edit activity · 11AM'));
});
