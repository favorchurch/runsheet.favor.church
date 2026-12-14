/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ServiceWorkspacePage from '@/app/(v3)/services/[channelId]/page';
import ServiceWorkspaceLoading from '@/app/(v3)/services/[channelId]/loading';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { requireV3User } from '@/v3/signin/gate';
import { fixturePlan } from '../fixtures/data';
import { loadWorkspaceSongs } from '../loadSongs';
import { WorkspaceError } from '../states';

jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
// The page checks ids with the shared Rock int4 rule; its module also loads the Rock session, which jsdom cannot.
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({
  PG_INT4_MAX: 2_147_483_647,
  isValidChannelId: (id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647,
}));
jest.mock('@/server-actions/v3/plan/activities', () => ({
  addActivity: jest.fn(),
  moveActivity: jest.fn(),
  duplicateActivity: jest.fn(),
  deleteActivity: jest.fn(),
  restoreActivity: jest.fn(),
}));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('../loadSongs', () => ({ loadWorkspaceSongs: jest.fn() }));
const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
  usePathname: () => '/services/42',
}));

const mockPlan = jest.mocked(getServicePlan);
const mockUser = jest.mocked(requireV3User);
const mockSongs = jest.mocked(loadWorkspaceSongs);

async function open(channelId: string) {
  render(await ServiceWorkspacePage({ params: Promise.resolve({ channelId }) }));
}

beforeEach(() => {
  jest.clearAllMocks();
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
    const plan = { ...fixturePlan({ canEdit: false }), channelId: 42, name: 'Sunday Service // Sun 13 Dec // 9AM' };
    mockPlan.mockResolvedValueOnce({ success: true, plan });
    await open('42');
    expect(mockSongs).toHaveBeenCalledWith(plan);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sunday Service · 9:00 AM');
    expect(screen.getByText('Sun 13 Dec · Main Auditorium')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Fast Songs/ }));
    expect(screen.queryByRole('button', { name: 'Add below' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
    expect(screen.queryByText('Preacher notes')).not.toBeInTheDocument();
  });

  it('gives editors the planner controls, bound to this channel', async () => {
    const { addActivity } = jest.requireMock('@/server-actions/v3/plan/activities');
    addActivity.mockResolvedValue({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    mockPlan.mockResolvedValueOnce({ success: true, plan: { ...fixturePlan({ canEdit: true }), channelId: 42 } });
    await open('42');
    fireEvent.click(screen.getByRole('button', { name: 'Add activity' }));
    expect(addActivity).toHaveBeenCalledWith({ channelId: 42, afterItemId: 13, title: 'New activity', durationMinutes: 5 });
    expect(await screen.findByText('Could not add an activity. Failed to save changes to Rock.')).toBeInTheDocument();
  });

  it('reloads the plan from Rock after a change lands', async () => {
    const { duplicateActivity } = jest.requireMock('@/server-actions/v3/plan/activities');
    duplicateActivity.mockResolvedValue({ status: 'saved', itemId: 500, history: { recorded: false } });
    mockPlan.mockResolvedValueOnce({ success: true, plan: { ...fixturePlan({ canEdit: true }), channelId: 42 } });
    await open('42');
    fireEvent.click(screen.getByRole('button', { name: /MC1/ }));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for MC1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
    expect(duplicateActivity).toHaveBeenCalledWith({ channelId: 42, itemId: 7 });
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
