/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import RunsheetTabLoading from '@/app/(v3)/runsheet/loading';
import RunsheetTabPage from '@/app/(v3)/runsheet/page';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { requireV3User } from '@/v3/signin/gate';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';

jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/runsheet-tab/runsheet-tab.css', () => ({}));
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels', () => ({ rockGetAvailableRunsheetChannels: jest.fn() }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/workspace/loadSongs', () => ({ loadWorkspaceSongs: jest.fn() }));
const mockRefresh = jest.fn();
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh, replace: mockReplace }),
  usePathname: () => '/runsheet',
}));

const mockChannels = jest.mocked(rockGetAvailableRunsheetChannels);
const mockPlan = jest.mocked(getServicePlan);
const mockUser = jest.mocked(requireV3User);
const mockSongs = jest.mocked(loadWorkspaceSongs);

const MANILA_USER = { contact: { id: 7, campusId: 1 } } as never;
const SUNDAY_947 = new Date('2026-12-13T01:47:00Z');

const CHANNELS = [
  { id: 2291, name: 'MNL Sunday Service // December 13, 2026 // 9AM', time: '9AM' },
  { id: 2292, name: 'MNL Sunday Service // December 13, 2026 // 11AM', time: '11AM' },
  { id: 2300, name: 'MNL Sunday Service // December 20, 2026 // 9AM', time: '9AM' },
];

async function open(searchParams: { service?: string | string[] } = {}) {
  render(await RunsheetTabPage({ searchParams: Promise.resolve(searchParams) }));
}

const planFor = (id: number, startMinutes = 8 * 60) => ({
  success: true as const,
  plan: {
    ...fixturePlan({ canEdit: false, entitled: false, startMinutes }),
    channelId: id,
    name: 'MNL Sunday Service // December 13, 2026 // 9AM',
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: SUNDAY_947 });
  mockUser.mockResolvedValue(MANILA_USER);
  mockChannels.mockResolvedValue({ success: true, channels: CHANNELS });
  mockPlan.mockImplementation(async (id: number) => planFor(id));
  mockSongs.mockResolvedValue({});
});

afterEach(() => {
  jest.useRealTimers();
});

describe('/runsheet', () => {
  it('re-checks the V3 gate with this page as the return path before reading anything', async () => {
    mockUser.mockRejectedValueOnce(new Error('NEXT_REDIRECT: /signin?returnTo=%2Frunsheet'));
    await expect(RunsheetTabPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_REDIRECT');
    expect(mockUser).toHaveBeenCalledWith('/runsheet');
    expect(mockChannels).not.toHaveBeenCalled();
    expect(mockPlan).not.toHaveBeenCalled();
  });

  it("opens today's service for the campus: the latest one that has started, with a picker for the other", async () => {
    await open();
    expect(mockPlan.mock.calls.map(([id]) => id).sort()).toEqual([2291, 2292]); // each once: the chosen plan is reused
    expect(screen.getByRole('heading', { level: 1, name: 'Runsheet' })).toBeInTheDocument();
    expect(screen.getByText('MNL Sunday Service · 9:00 AM · Manila time 9:47 AM')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Service: 9:00 AM' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Earlier/ })).toHaveTextContent('10 activities, 8:00 AM to 9:44 AM');
    expect(screen.queryByRole('button', { name: /add activity/i })).not.toBeInTheDocument();
  });

  it('opens the running service by its plan window even when the names order them the other way', async () => {
    // Named 9AM and 11AM, but the 9AM plan starts at 9:30 and the 11AM plan at 8:00; both run at 9:47.
    mockPlan.mockImplementation(async (id: number) => planFor(id, id === 2291 ? 9 * 60 + 30 : 8 * 60));
    await open();
    expect(mockPlan).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Service: 9:00 AM' })).toBeInTheDocument();
    expect(mockSongs).toHaveBeenCalledWith(expect.objectContaining({ channelId: 2291 }));

    jest.clearAllMocks();
    mockPlan.mockImplementation(async (id: number) => planFor(id, id === 2291 ? 8 * 60 : 9 * 60 + 30));
    mockSongs.mockResolvedValue({});
    document.body.innerHTML = '';
    await open();
    expect(mockSongs).toHaveBeenCalledWith(expect.objectContaining({ channelId: 2292 }));
  });

  it('falls back to the name when a plan cannot be read for the choice', async () => {
    mockPlan.mockImplementation(async (id: number) =>
      id === 2292 ? ({ success: false, error: 'Could not load this service plan right now.' } as never) : planFor(id),
    );
    await open();
    expect(screen.getByRole('button', { name: 'Service: 9:00 AM' })).toBeInTheDocument();
  });

  it('opens the service asked for with ?service when it is one of today', async () => {
    await open({ service: '2292' });
    expect(mockPlan).toHaveBeenCalledTimes(1);
    expect(mockPlan).toHaveBeenCalledWith(2292);
  });

  it.each([['2300'], ['9999'], ['abc'], ['007']])(
    "never loads a runsheet that is not one of today's services (?service=%s)",
    async (service) => {
      await open({ service });
      expect(mockPlan).not.toHaveBeenCalledWith(2300);
      expect(mockPlan).not.toHaveBeenCalledWith(9999);
      expect(mockPlan).toHaveBeenCalledWith(2291);
    },
  );

  it('navigates to the chosen service through the address', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Service: 9:00 AM' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: '11:00 AM · MNL Sunday Service' }));
    expect(mockReplace).toHaveBeenCalledWith('/runsheet?service=2292', { scroll: false });
  });

  it('shows no picker when one service runs today', async () => {
    mockChannels.mockResolvedValue({ success: true, channels: [CHANNELS[0], CHANNELS[2]] });
    await open();
    expect(screen.queryByRole('button', { name: /^Service:/ })).not.toBeInTheDocument();
  });

  it('shows the empty state naming the next service when nothing is scheduled today', async () => {
    mockChannels.mockResolvedValue({ success: true, channels: [CHANNELS[2]] });
    await open();
    expect(mockPlan).not.toHaveBeenCalled();
    expect(screen.getByText('No service today')).toBeInTheDocument();
    expect(screen.getByText('Nothing is scheduled for today.')).toBeInTheDocument();
    expect(screen.getByText(/Your next one is MNL Sunday Service, Sun 20 Dec, 9:00 AM\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse services' })).toHaveAttribute('href', '/services');
  });

  it('says there is no later service when none is scheduled', async () => {
    mockChannels.mockResolvedValue({ success: true, channels: [] });
    await open();
    expect(screen.getByText(/No later service has a runsheet yet\./)).toBeInTheDocument();
  });

  it('ignores services of another campus for a person with a home campus', async () => {
    mockChannels.mockResolvedValue({
      success: true,
      channels: [{ id: 5000, name: 'BNE Sunday Service // December 13, 2026 // 9:30AM', time: '9:30AM' }],
    });
    await open();
    expect(mockPlan).not.toHaveBeenCalled();
    expect(screen.getByText('No service today')).toBeInTheDocument();
  });

  it('shows a retryable error when the runsheet list could not be read', async () => {
    mockChannels.mockResolvedValue({ success: false, channels: [], error: 'Failed to fetch runsheet channels' });
    await open();
    expect(screen.getByRole('alert')).toHaveTextContent('The runsheet could not be loaded.Rock did not respond. Nothing was changed.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRefresh).toHaveBeenCalled();
  });

  it('shows No access without naming the runsheet when the server hides it', async () => {
    mockPlan.mockResolvedValueOnce({ success: false, error: 'You do not have access to this runsheet.' });
    await open();
    expect(screen.getByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument();
    expect(screen.queryByText(/Sunday Service/)).not.toBeInTheDocument();
  });

  it('shows a retryable error when the plan could not be read', async () => {
    mockPlan.mockResolvedValueOnce({ success: false, error: 'Could not load this service plan right now.' });
    await open();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('loads songs for the plan it shows', async () => {
    await open();
    expect(mockSongs).toHaveBeenCalledWith(expect.objectContaining({ channelId: 2291 }));
  });

  it('loads with the page header and a skeleton in its final shape', () => {
    render(<RunsheetTabLoading />);
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Runsheet' })).toBeInTheDocument();
    expect(document.querySelectorAll('.v3-ws-sk-list li')).toHaveLength(7);
  });
});
