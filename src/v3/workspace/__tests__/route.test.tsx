/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import ServiceWorkspacePage from '@/app/(v3)/services/[channelId]/page';
import ServiceWorkspaceLoading from '@/app/(v3)/services/loading';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { requireV3User } from '@/v3/signin/gate';
import { fixturePlan } from '../fixtures/data';
import { loadWorkspaceSongs } from '../loadSongs';
import { takeHistoryStep } from '@/v3/home/homeReturn';
import { reportActionError, resetAppUpdateForTests } from '@/v3/recovery/appUpdate';
import { WorkspaceError } from '../states';

// Async waits get headroom for a loaded machine; the default 1s flaked under heavy parallel load.
configure({ asyncUtilTimeout: 5000 });

jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
// The page checks ids with the shared Rock int4 rule; its module also loads the Rock session, which jsdom cannot.
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({
  PG_INT4_MAX: 2_147_483_647,
  isValidChannelId: (id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647,
}));
// The service actions bind server actions that need a Node runtime; their sheets are not opened here.
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({
  addActivity: jest.fn(),
  moveActivity: jest.fn(),
  duplicateActivity: jest.fn(),
  deleteActivity: jest.fn(),
  restoreActivity: jest.fn(),
}));
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({ saveDraft: jest.fn() }));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('../loadSongs', () => ({ loadWorkspaceSongs: jest.fn() }));
const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => '/services/42',
  useRouter: () => ({ prefetch: jest.fn(), refresh: mockRefresh, push: jest.fn(), replace: jest.fn() }),
}));

const mockPlan = jest.mocked(getServicePlan);
const mockUser = jest.mocked(requireV3User);
const mockSongs = jest.mocked(loadWorkspaceSongs);

async function open(channelId: string, search?: { from?: string | string[]; activity?: string | string[] }) {
  render(await ServiceWorkspacePage({ params: Promise.resolve({ channelId }), searchParams: search && Promise.resolve(search) }));
}

beforeEach(() => {
  jest.clearAllMocks();
  // A running service opens at its campus time line; jsdom does not scroll.
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  mockUser.mockResolvedValue({} as never);
  mockSongs.mockResolvedValue({});
});

describe('/services/[channelId]', () => {
  it('re-checks the V3 gate with this page as the return path before loading anything', async () => {
    mockUser.mockRejectedValueOnce(new Error('NEXT_REDIRECT: /signin?returnTo=%2Fservices%2F42'));
    await expect(ServiceWorkspacePage({ params: Promise.resolve({ channelId: '42' }) })).rejects.toThrow('NEXT_REDIRECT');
    expect(mockUser).toHaveBeenCalledWith('/services/42');
    expect(mockPlan).not.toHaveBeenCalled();
  });

  it('shows No access for a Kids or Grow runsheet the server hides from this person', async () => {
    mockPlan.mockResolvedValueOnce({ success: false, error: 'This runsheet no longer exists. It may have been deleted already.', notFound: true });
    await open('42');
    expect(mockPlan).toHaveBeenCalledWith(42);
    expect(screen.getByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument();
    expect(screen.getByText('You do not have access to this runsheet.')).toBeInTheDocument();
    expect(screen.queryByText(/Kids|Grow/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Services' })).toHaveAttribute('href', '/services');
  });

  it('gives the stamp and the time of the read with a No access too (issue 647)', async () => {
    const user = { contact: { id: 7 } };
    mockUser.mockResolvedValueOnce(user as never);
    mockPlan.mockResolvedValueOnce({ success: false, error: 'This runsheet no longer exists. It may have been deleted already.', notFound: true });
    const page = await ServiceWorkspacePage({ params: Promise.resolve({ channelId: '42' }) });
    expect(page.props).toMatchObject({ stamp: viewerStamp(user as never), readAt: expect.any(String) });
  });

  it('shows No access without asking Rock for an id that is not a channel id', async () => {
    await open('007');
    expect(mockPlan).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument();
  });

  it.each(['1', '1000000000', '2147483647'])('asks Rock for %s, a positive Rock int4 id', async (channelId) => {
    mockPlan.mockResolvedValueOnce({ success: false, error: 'This runsheet no longer exists. It may have been deleted already.', notFound: true });
    await open(channelId);
    expect(mockPlan).toHaveBeenCalledWith(Number(channelId));
  });

  it.each(['0', '2147483648', '9999999999', '00042', '-1', '1e3', '12a', ' 42'])(
    'shows No access without asking Rock for %p, which is not a Rock int4 id',
    async (channelId) => {
      await open(channelId);
      expect(mockPlan).not.toHaveBeenCalled();
      expect(screen.getByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument();
    },
  );

  it('shows a retryable error when the plan could not be read', async () => {
    mockPlan.mockResolvedValueOnce({ success: false, error: 'Could not load this service plan right now.' });
    await open('42');
    expect(screen.getByRole('alert')).toHaveTextContent('The runsheet could not be loaded.Rock did not respond. Nothing was changed.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRefresh).toHaveBeenCalled();
  });

  it('renders the workspace read-only for a viewer, with the heading split from the runsheet name', async () => {
    const plan = { ...fixturePlan({ canEdit: false }), channelId: 42, name: 'Sunday Service // December 20, 2026 // 9AM' };
    mockPlan.mockResolvedValueOnce({ success: true, plan });
    await open('42');
    expect(mockSongs).toHaveBeenCalledWith(plan);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sunday Service · 9AM');
    expect(document.querySelector('.v3-ws-sub')).toHaveTextContent('9AM · Sun 20 Dec · Manila · Main Auditorium');
    // #305: a viewer's bar holds only the Timeline / Table switch, no Edit.
    expect(document.querySelector('.v3-wsbar')).toHaveAttribute('data-state', 'view');
    expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Fast Songs/ }));
    expect(screen.queryByRole('button', { name: 'Add below' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
    expect(screen.queryByText('Preacher notes')).not.toBeInTheDocument();
  });

  it('#286: a Global runsheet reads in the Brisbane viewer zone with the Manila strip above the activities', async () => {
    mockUser.mockResolvedValue({ contact: { id: 7, campusId: 2 } } as never);
    const plan = { ...fixturePlan({ canEdit: false }), channelId: 42, name: 'Global Prayer Night // January 20, 2027 // 6PM', subtitle: '' };
    mockPlan.mockResolvedValueOnce({ success: true, plan });
    await open('42');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Global Prayer Night · 8PM');
    expect(document.querySelector('.v3-ws-sub')).toHaveTextContent('Wed 20 Jan · Global');
    expect(document.querySelector('.v3-ws-tz')).toHaveTextContent('Times are in BNE time. Starts 6PM MNL.');
    // The fixture plan's first activity starts 8:00 AM in Manila: Brisbane reads it two hours on.
    expect(document.querySelector('.v3-act-start')).toHaveTextContent('10:00 AM');
  });

  it('#286: a Manila viewer of a Global runsheet gets no strip', async () => {
    mockUser.mockResolvedValue({ contact: { id: 7, campusId: 1 } } as never);
    const plan = { ...fixturePlan({ canEdit: false }), channelId: 42, name: 'Global Prayer Night // January 20, 2027 // 6PM', subtitle: '' };
    mockPlan.mockResolvedValueOnce({ success: true, plan });
    await open('42');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Global Prayer Night · 6PM');
    expect(document.querySelector('.v3-ws-tz')).not.toBeInTheDocument();
    expect(document.querySelector('.v3-act-start')).toHaveTextContent('8:00 AM');
  });

  it('#286: a person without Global access opening a Global link gets the shipped No access screen', async () => {
    mockPlan.mockResolvedValueOnce({ success: false, error: 'This runsheet no longer exists. It may have been deleted already.', notFound: true });
    await open('42');
    expect(screen.getByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument();
    expect(screen.getByText('You do not have access to this runsheet.')).toBeInTheDocument();
    expect(screen.queryByText(/Global/)).not.toBeInTheDocument();
  });

  it('J18: a running service opened from Services is the same workspace, with Back, editing on', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-13T01:47:00Z') }); // 9:47 AM Manila
    try {
      const plan = { ...fixturePlan({ canEdit: true }), channelId: 42, name: 'MNL Sunday Service // December 13, 2026 // 9AM' };
      mockPlan.mockResolvedValueOnce({ success: true, plan });
      await open('42');
      expect(screen.getByRole('link', { name: 'Back to Services' })).toHaveAttribute('href', '/services');
      expect(screen.queryByText('Editing is off during the service')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Finish editing and return to reading' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Earlier/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Choose another service today/ })).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  describe('Back (#281)', () => {
    afterEach(() => window.history.replaceState({}, '', '/'));

    it('goes to Home for a runsheet opened from a Home card, and marks the step so Home restores its card', async () => {
      mockPlan.mockResolvedValueOnce({ success: true, plan: { ...fixturePlan({ canEdit: false }), channelId: 42 } });
      await open('42', { from: 'home' });
      const back = screen.getByRole('link', { name: 'Back to Home' });
      expect(back).toHaveAttribute('href', '/');
      expect(back).toHaveAttribute('title', 'Back to Home');
      expect(screen.queryByRole('link', { name: 'Back to Services' })).toBeNull();
      takeHistoryStep();
      fireEvent.click(back);
      expect(takeHistoryStep()).toBe(true);
    });

    it.each([[undefined], [{}], [{ from: 'roster' }], [{ from: ['services'] }]])('goes to Services from anywhere else (%p)', async (search) => {
      mockPlan.mockResolvedValueOnce({ success: true, plan: { ...fixturePlan({ canEdit: false }), channelId: 42 } });
      await open('42', search);
      const back = screen.getByRole('link', { name: 'Back to Services' });
      expect(back).toHaveAttribute('href', '/services');
      takeHistoryStep();
      fireEvent.click(back);
      expect(takeHistoryStep()).toBe(false);
    });

    it('matches the final Back while loading and on the error state, read from the address', async () => {
      window.history.replaceState({}, '', '/services/42?from=home');
      const loading = render(<ServiceWorkspaceLoading />);
      expect(await screen.findByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/');
      loading.unmount();
      render(<WorkspaceError />);
      expect(await screen.findByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/');
    });

    it('does not mark the step for a new-tab click on Back to Home', async () => {
      mockPlan.mockResolvedValueOnce({ success: true, plan: { ...fixturePlan({ canEdit: false }), channelId: 42 } });
      await open('42', { from: 'home' });
      takeHistoryStep();
      fireEvent.click(screen.getByRole('link', { name: 'Back to Home' }), { metaKey: true });
      expect(takeHistoryStep()).toBe(false);
    });

    it('keeps from=home through a sign-in bounce', async () => {
      mockUser.mockRejectedValueOnce(new Error('NEXT_REDIRECT'));
      await expect(ServiceWorkspacePage({ params: Promise.resolve({ channelId: '42' }), searchParams: Promise.resolve({ from: 'home' }) })).rejects.toThrow('NEXT_REDIRECT');
      expect(mockUser).toHaveBeenCalledWith('/services/42?from=home');
    });

    it('offers Back to Home on No access and the error state from the first paint, as the route read it', async () => {
      mockPlan.mockResolvedValueOnce({ success: false, error: 'Rock did not respond.' } as never);
      await open('42', { from: 'home' });
      expect(screen.getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/');
    });

    it('offers Back to Home on No access for a runsheet opened from Home', async () => {
      window.history.replaceState({}, '', '/services/42?from=home');
      mockPlan.mockResolvedValueOnce({ success: false, error: 'This runsheet no longer exists. It may have been deleted already.', notFound: true });
      await open('42', { from: 'home' });
      // Synchronous: the route passed fromHome, so it is right before any effect runs.
      expect(screen.getByRole('link', { name: 'Back to Home' })).toHaveAttribute('href', '/');
    });

    it('keeps Services while loading a runsheet opened from anywhere else', () => {
      window.history.replaceState({}, '', '/services/42');
      render(<ServiceWorkspaceLoading />);
      expect(screen.getByRole('link', { name: 'Back to Services' })).toHaveAttribute('href', '/services');
    });
  });

  const pressSave = () => fireEvent.click(within(document.querySelector<HTMLElement>('.v3-ed')!).getByRole('button', { name: 'Save' }));

  it('gives editors the planner controls, bound to this channel', async () => {
    const { addActivity } = jest.requireMock('@/server-actions/v3/plan/activities');
    const { saveDraft } = jest.requireMock('@/server-actions/v3/plan/saveDraft');
    saveDraft.mockResolvedValue({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    mockPlan.mockResolvedValueOnce({ success: true, plan: { ...fixturePlan({ canEdit: true }), channelId: 42 } });
    await open('42');
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    expect(saveDraft).not.toHaveBeenCalled();
    pressSave();
    await waitFor(() =>
      expect(saveDraft).toHaveBeenCalledWith(
        expect.objectContaining({ channelId: 42, newRows: [expect.objectContaining({ afterItemId: 13, title: 'New activity', durationMinutes: 5 })] }),
      ),
    );
    expect(addActivity).not.toHaveBeenCalled();
    expect(await screen.findByText('Could not save.')).toBeInTheDocument();
  });

  it.each([false, true])('reloads the plan from Rock after a Save lands, unless the tab is older than the app (%s)', async (outdated) => {
    const { duplicateActivity } = jest.requireMock('@/server-actions/v3/plan/activities');
    const { saveDraft } = jest.requireMock('@/server-actions/v3/plan/saveDraft');
    saveDraft.mockImplementation(async (input: { newRows: Array<{ clientId: string }> }) => ({
      status: 'saved',
      items: input.newRows.map((row) => ({ target: { kind: 'row', clientId: row.clientId }, state: 'stored' })),
      conflicts: [],
      newIds: Object.fromEntries(input.newRows.map((row) => [row.clientId, 500])),
      changes: [],
      history: { recorded: true },
    }));
    mockPlan.mockResolvedValueOnce({ success: true, plan: { ...fixturePlan({ canEdit: true }), channelId: 42 } });
    await open('42');
    fireEvent.click(screen.getByRole('button', { name: /MC1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for MC1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(mockRefresh).not.toHaveBeenCalled();
    if (outdated) reportActionError(new UnrecognizedActionError('gone'));
    pressSave();
    if (outdated) await waitFor(() => expect(document.querySelector('.v3-ed')).toBeNull());
    else await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
    // There a refresh is a full page load, which would take every message with it (issue 806).
    if (outdated) expect(mockRefresh).not.toHaveBeenCalled();
    resetAppUpdateForTests();
    expect(saveDraft).toHaveBeenCalledWith(expect.objectContaining({ newRows: [expect.objectContaining({ afterItemId: 7 })] }));
    expect(duplicateActivity).not.toHaveBeenCalled();
  });

  describe('?activity= (a link from compare, Rico compare R5)', () => {
    afterEach(() => window.history.replaceState({}, '', '/'));

    it("opens a planner's service with that activity's editor open, then drops it from the address", async () => {
      window.history.replaceState({}, '', '/services/42?activity=11');
      mockPlan.mockResolvedValueOnce({ success: true, plan: { ...fixturePlan({ canEdit: true }), channelId: 42 } });
      await open('42', { activity: '11' });
      expect(document.querySelector('section.v3-ed')).toHaveTextContent('Sermon');
      expect(window.scrollTo).toHaveBeenCalled();
      await waitFor(() => expect(window.location.search).toBe(''));
    });

    it('opens no editor for a view-only person, and ignores an id that is not one of the plan', async () => {
      mockPlan.mockResolvedValueOnce({ success: true, plan: { ...fixturePlan({ canEdit: false }), channelId: 42 } });
      await open('42', { activity: '11' });
      expect(document.querySelector('section.v3-ed')).toBeNull();
    });

    it.each(['999', '011', '1e3', ['11', '12']])('opens no editor for %p', async (activity) => {
      mockPlan.mockResolvedValueOnce({ success: true, plan: { ...fixturePlan({ canEdit: true }), channelId: 42 } });
      await open('42', { activity });
      expect(document.querySelector('section.v3-ed')).toBeNull();
    });

    it('keeps the activity through a sign-in bounce', async () => {
      mockUser.mockRejectedValueOnce(new Error('NEXT_REDIRECT'));
      await expect(
        ServiceWorkspacePage({ params: Promise.resolve({ channelId: '42' }), searchParams: Promise.resolve({ from: 'home', activity: '11' }) }),
      ).rejects.toThrow('NEXT_REDIRECT');
      expect(mockUser).toHaveBeenCalledWith('/services/42?from=home&activity=11');
    });
  });

  it('loads with the service header and a skeleton in its final shape', () => {
    render(<ServiceWorkspaceLoading />);
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Loading the runsheet');
    expect(document.querySelectorAll('.v3-ws-sk-list li')).toHaveLength(7);
  });

  it('lets the error state retry through a given handler', () => {
    const onRetry = jest.fn();
    render(<WorkspaceError onRetry={onRetry} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
