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
import { AppShell } from '@/v3/shell/AppShell';
import type { RunsheetTabSearchParams } from '../RunsheetTabContent';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';

jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
// The service actions bind server actions that need a Node runtime; their sheets are not opened here.
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({
  addActivity: jest.fn(),
  moveActivity: jest.fn(),
  duplicateActivity: jest.fn(),
  deleteActivity: jest.fn(),
  restoreActivity: jest.fn(),
}));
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

/** The page, then the content it streams behind its skeleton, rendered the way the server resolves it. */
async function open(searchParams: RunsheetTabSearchParams = {}, withShell = false) {
  const page = await RunsheetTabPage({ searchParams: Promise.resolve(searchParams) });
  const content = page.props.children;
  const workspace = await content.type(content.props);
  return render(withShell ? (
    <AppShell user={{ name: 'Demo', initials: 'D', campus: 'Manila' }} homeCampus="MNL" readLiveNav={async () => []}>
      {workspace}
    </AppShell>
  ) : workspace);
}

// The 9:00 AM service runs 8:00 to 10:46, the 11:00 AM one 10:00 to 12:46.
const planFor = (id: number, canEdit = false, startMinutes = id === 2292 ? 600 : 480) => ({
  success: true as const,
  plan: {
    ...fixturePlan({ canEdit, entitled: false, startMinutes }),
    channelId: id,
    name: CHANNELS.find((c) => c.id === id)?.name ?? 'MNL Sunday Service // December 13, 2026 // 9AM',
  },
});
const pickerButton = () => screen.getByRole('button', { name: /Choose another service today$/ });

beforeEach(() => {
  jest.clearAllMocks();
  window.history.replaceState(null, '', '/runsheet');
  // A running service opens at its campus time line; jsdom does not scroll.
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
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

  it('shows the workspace skeleton (header without Back) as the fallback while the service is read', async () => {
    const page = await RunsheetTabPage({ searchParams: Promise.resolve({}) });
    // The gate has passed, and nothing has been read yet: the data is read inside the streamed content.
    expect(mockUser).toHaveBeenCalledWith('/runsheet');
    expect(mockChannels).not.toHaveBeenCalled();
    render(page.props.fallback);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Loading the runsheet');
    expect(screen.queryByRole('link', { name: 'Back to Services' })).not.toBeInTheDocument();
  });

  it("opens today's running service in the workspace, without Back, the title a picker for the others", async () => {
    await open();
    expect(mockPlan.mock.calls.map(([id]) => id).sort()).toEqual([2291, 2292]);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('MNL Sunday Service · 9:00 AM');
    expect(pickerButton()).toHaveAccessibleName('MNL Sunday Service, 9:00 AM. Choose another service today');
    expect(screen.queryByRole('link', { name: 'Back to Services' })).not.toBeInTheDocument();
    expect(document.querySelector('.v3-ws-sub')).toHaveTextContent('Live · 9:00 AM · Sun 13 Dec · Manila · Main Auditorium');
    expect(screen.getByRole('button', { name: /^Earlier/ })).toHaveTextContent('10 activities, 8:00 AM to 9:44 AM');
    expect(screen.queryByRole('button', { name: /add activity/i })).not.toBeInTheDocument();
  });

  it('names the service it opened in the address, so a reload after the planned end keeps it open', async () => {
    await open();
    expect(window.location.pathname + window.location.search).toBe('/runsheet?autoService=2291');
    // A reload once the 9:00 AM service has ended still opens it, because the address names it.
    jest.setSystemTime(new Date('2026-12-13T03:20:00Z'));
    await open({ autoService: new URLSearchParams(window.location.search).get('autoService')! });
    expect(screen.getAllByRole('heading', { level: 1 }).at(-1)).toHaveTextContent('MNL Sunday Service · 9:00 AM');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each([{}, { autoService: '2291' }])('does not treat an automatic upcoming fallback as a manual selection (%j)', async (query) => {
    jest.setSystemTime(new Date('2026-12-12T23:15:00Z'));
    await open(query, true);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('MNL Sunday Service · 9:00 AM');
    expect(screen.queryByRole('link', { name: 'Live Runsheet' })).not.toBeInTheDocument();
  });

  it('shows the Runsheet 4th tab for an explicitly selected upcoming service', async () => {
    jest.setSystemTime(new Date('2026-12-12T23:15:00Z'));
    await open({ service: '2292' }, true);
    expect(screen.getAllByRole('link', { name: 'Runsheet' })[0]).toHaveAttribute('href', '/services/2292');
  });

  it('opens the running service with editing on for a planner; Finish editing reads, Edit edits again', async () => {
    mockPlan.mockImplementation(async (id: number) => planFor(id, true));
    await open();
    expect(screen.queryByText('Editing is off during the service')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Finish editing and return to reading' }));
    expect(screen.getByText('Editing is off during the service')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add activity' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeInTheDocument();
  });

  it('opens the next service today when none is running', async () => {
    jest.setSystemTime(new Date('2026-12-12T23:15:00Z')); // 7:15 AM
    await open();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('MNL Sunday Service · 9:00 AM');
    expect(screen.queryByText('Live')).not.toBeInTheDocument();
  });

  it('opens the 11:00 AM service once the 9:00 AM one has ended, and marks the 9:00 AM one Ended', async () => {
    jest.setSystemTime(new Date('2026-12-13T03:20:00Z')); // 11:20 AM
    await open();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('MNL Sunday Service · 11:00 AM');
    fireEvent.click(pickerButton());
    expect(screen.getAllByRole('menuitemradio').map((o) => o.textContent)).toEqual([
      'MNL Sunday Service · 9:00 AM · Ended',
      'MNL Sunday Service · 11:00 AM · Live',
    ]);
  });

  it('opens the running service by its plan window even when the names order them the other way', async () => {
    // Named 9AM and 11AM, but the 9AM plan starts at 9:30 and the 11AM plan at 8:00; both run at 9:47.
    mockPlan.mockImplementation(async (id: number) => planFor(id, false, id === 2291 ? 9 * 60 + 30 : 8 * 60));
    await open();
    expect(mockPlan).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('MNL Sunday Service · 9:00 AM');
    expect(mockSongs).toHaveBeenCalledWith(expect.objectContaining({ channelId: 2291 }));

    // Flipped: the 11AM plan now starts last, so it opens although it is the second row.
    jest.clearAllMocks();
    document.body.innerHTML = '';
    mockPlan.mockImplementation(async (id: number) => planFor(id, false, id === 2291 ? 8 * 60 : 9 * 60 + 30));
    mockSongs.mockResolvedValue({});
    await open();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('MNL Sunday Service · 11:00 AM');
    expect(mockSongs).toHaveBeenCalledWith(expect.objectContaining({ channelId: 2292 }));
  });

  it('leaves out a service whose plan read throws, even when it would be the one running', async () => {
    jest.setSystemTime(new Date('2026-12-13T03:20:00Z')); // 11:20 AM: only 11:00 AM would be running
    mockPlan.mockImplementation(async (id: number) => {
      if (id === 2292) throw new Error('Rock timed out');
      return planFor(id);
    });
    await open();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('MNL Sunday Service · 9:00 AM');
    expect(document.querySelector('.v3-ws-sub')).toHaveTextContent(/^Ended/);
    expect(screen.queryByRole('button', { name: /Choose another service today/ })).not.toBeInTheDocument();
  });

  it.each([
    ['throws', () => Promise.reject(new Error('Rock timed out'))],
    ['fails', () => Promise.resolve({ success: false as const, error: 'Could not load this service plan right now.' })],
  ])('shows a retryable error, keeping the address, when the requested service read %s', async (_, read) => {
    window.history.replaceState(null, '', '/runsheet?service=2292');
    mockPlan.mockImplementation(async (id: number) => (id === 2292 ? (read() as never) : planFor(id)));
    await open({ service: '2292' });
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/9:00 AM/)).not.toBeInTheDocument();
    expect(window.location.search).toBe('?service=2292');
  });

  it('shows a retry error without switching or rewriting the address when an automatically pinned plan read fails', async () => {
    window.history.replaceState(null, '', '/runsheet?autoService=2292');
    mockPlan.mockImplementation(async (id: number) => id === 2292
      ? { success: false, error: 'Could not load this service plan right now.' }
      : planFor(id));

    await open({ autoService: '2292' });
    expect(mockPlan.mock.calls.map(([id]) => id).sort()).toEqual([2291, 2292]);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(window.location.search).toBe('?autoService=2292');
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('opens the service asked for with ?service when it is one of today', async () => {
    await open({ service: '2292' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('MNL Sunday Service · 11:00 AM');
  });

  it.each([['2300'], ['9999'], ['abc'], ['007']])(
    "never loads a runsheet that is not one of today's services (?service=%s)",
    async (service) => {
      await open({ service });
      expect(mockPlan.mock.calls.map(([id]) => id).sort()).toEqual([2291, 2292]);
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('MNL Sunday Service · 9:00 AM');
    },
  );

  it('navigates to the chosen service through the address', async () => {
    await open();
    fireEvent.click(pickerButton());
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'MNL Sunday Service · 11:00 AM' }));
    expect(mockReplace).toHaveBeenCalledWith('/runsheet?service=2292', { scroll: false });
  });

  it('lets the viewer explicitly choose the same upcoming service the picker automatically opened', async () => {
    jest.setSystemTime(new Date('2026-12-12T23:15:00Z'));
    const automatic = await open({}, true);
    expect(screen.queryByRole('link', { name: 'Live Runsheet' })).not.toBeInTheDocument();
    fireEvent.click(pickerButton());
    const offer = screen.getByRole('menuitemradio', { name: 'MNL Sunday Service · 9:00 AM' });
    expect(offer).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(offer);
    expect(mockReplace).toHaveBeenCalledWith('/runsheet?service=2291', { scroll: false });

    automatic.unmount();
    await open({ service: '2291' }, true);
    expect(screen.getAllByRole('link', { name: 'Runsheet' })[0]).toHaveAttribute('href', '/services/2291');
  });

  it('shows no picker when one service runs today', async () => {
    mockChannels.mockResolvedValue({ success: true, channels: [CHANNELS[0], CHANNELS[2]] });
    await open();
    expect(screen.queryByRole('button', { name: /Choose another service today/ })).not.toBeInTheDocument();
  });

  it('C14: a restricted runsheet the server refuses is never offered in the picker', async () => {
    mockPlan.mockImplementation(async (id: number) =>
      id === 2292 ? { success: false as const, error: 'You do not have access to this runsheet.' } : planFor(id),
    );
    await open({ service: '2292' });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('MNL Sunday Service · 9:00 AM');
    expect(screen.queryByRole('button', { name: /Choose another service today/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/11:00 AM/)).not.toBeInTheDocument();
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

  it('shows No access without naming the runsheet when the server hides every service today', async () => {
    mockPlan.mockResolvedValue({ success: false, error: 'You do not have access to this runsheet.' });
    await open();
    expect(screen.getByRole('heading', { level: 1, name: 'No access' })).toBeInTheDocument();
    expect(screen.queryByText(/Sunday Service/)).not.toBeInTheDocument();
  });

  it('shows a retryable error, not No access, when every read throws or one throws beside a refusal', async () => {
    mockPlan.mockRejectedValue(new Error('Rock timed out'));
    await open();
    expect(screen.getByRole('alert')).toBeInTheDocument();

    document.body.innerHTML = '';
    mockPlan.mockImplementation(async (id: number) => {
      if (id === 2292) throw new Error('Rock timed out');
      return { success: false as const, error: 'You do not have access to this runsheet.' };
    });
    await open();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'No access' })).not.toBeInTheDocument();

    document.body.innerHTML = '';
    mockPlan.mockImplementation(async (id: number) =>
      id === 2291
        ? { success: false as const, error: 'You do not have access to this runsheet.' }
        : { success: false as const, error: 'Could not load this service plan right now.' },
    );
    await open();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'No access' })).not.toBeInTheDocument();
  });

  it('shows a retryable error when no plan of today could be read', async () => {
    mockPlan.mockResolvedValue({ success: false, error: 'Could not load this service plan right now.' });
    await open();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('loads songs for the plan it shows', async () => {
    await open();
    expect(mockSongs).toHaveBeenCalledWith(expect.objectContaining({ channelId: 2291 }));
  });

  it('loads as the workspace, without Back, with a skeleton in its final shape', () => {
    render(<RunsheetTabLoading />);
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Loading the runsheet');
    expect(screen.queryByRole('link', { name: 'Back to Services' })).not.toBeInTheDocument();
    expect(document.querySelectorAll('.v3-ws-sk-list li')).toHaveLength(7);
  });
});
