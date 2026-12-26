/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { AppRouterContext, type AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useRouter } from 'next/navigation';
import { useLeaveGuard } from '@/v3/draft/leave';
import { AppShell } from '../AppShell';

jest.mock('@/connect-ai/connect-ai.js', () => ({}));
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), usePathname: () => '/services/1' }));

const USER = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea@example.test' };
const push = jest.fn();
const router = { push, replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() } as unknown as AppRouterInstance;

function Page({ dirty }: { dirty: boolean }) {
  const app = useRouter();
  const guard = useLeaveGuard({ dirty, save: async () => true, discard: () => undefined, dialog: () => <p>Asked</p> });
  return (
    <>
      <button type="button" onClick={() => app.push('/roster')}>
        Go
      </button>
      {guard.dialog}
    </>
  );
}

const show = (dirty: boolean) =>
  render(
    <AppRouterContext.Provider value={router}>
      <AppShell user={USER}>
        <Page dirty={dirty} />
      </AppShell>
    </AppRouterContext.Provider>,
  );

beforeEach(() => push.mockClear());

describe('the router under the shell (issue 542)', () => {
  it('asks before a page loses unsaved changes', () => {
    show(true);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByText('Asked')).toBeInTheDocument();
  });

  it('goes at once with nothing unsaved', () => {
    show(false);
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(push).toHaveBeenCalledWith('/roster', undefined);
    expect(screen.queryByText('Asked')).toBeNull();
  });
});
