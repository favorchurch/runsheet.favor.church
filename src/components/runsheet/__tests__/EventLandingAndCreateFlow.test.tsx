/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';
import { RunsheetManager } from '@/components/runsheet/RunsheetManager';
import { RunsheetLandingView } from '@/components/runsheet/RunsheetLandingView';
import { canUserEditRunsheet, hasFullEditorRole } from '@/lib/permissions';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import { rockCreateEventRunsheets } from '@/server-actions/rockCreateEventRunsheets';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@auth0/nextjs-auth0', () => ({ getSession: jest.fn().mockResolvedValue(null) }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn().mockResolvedValue({}) }));
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPost: jest.fn() }));
jest.mock('@/lib/permissions', () => ({
  canUserEditRunsheet: jest.fn(),
  hasFullEditorRole: jest.fn().mockReturnValue(true),
}));
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels', () => ({
  rockGetAvailableRunsheetChannels: jest.fn(),
}));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({
  rockGetRunsheetDetails: jest.fn(),
}));
jest.mock('@/server-actions/rockSearchEvents', () => ({
  rockSearchEvents: jest.fn().mockResolvedValue({ success: true, matches: [] }),
}));
jest.mock('@/server-actions/rockCreateEventRunsheets', () => ({
  rockCreateEventRunsheets: jest.fn().mockResolvedValue({ success: true, sessions: [] }),
}));
jest.mock('@/server-actions/eventSuggestions', () => ({
  suggestEvent: jest.fn(),
  listEventSuggestions: jest.fn().mockResolvedValue({ success: true, suggestions: [] }),
  resolveEventSuggestion: jest.fn(),
}));
jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
  success: jest.fn(),
  error: jest.fn(),
}));
jest.mock('@/components/runsheet/CreateRunsheetForm', () => ({
  CreateRunsheetForm: () => <div data-testid="sunday-service-form">Sunday service form</div>,
}));
jest.mock('@/components/runsheet/RunsheetTableEditor', () => ({
  RunsheetTableEditor: ({ channelId }: { channelId: number }) => (
    <div data-testid="runsheet-editor" data-channel-id={channelId} />
  ),
}));
jest.mock('@/components/runsheet/RunsheetCompareView', () => ({
  RunsheetCompareView: () => null,
}));

const mockCanUserEdit = jest.mocked(canUserEditRunsheet);
const mockGetChannels = jest.mocked(rockGetAvailableRunsheetChannels);
const mockGetDetails = jest.mocked(rockGetRunsheetDetails);
const mockSearchEvents = jest.mocked(rockSearchEvents);
const mockCreateEventRunsheets = jest.mocked(rockCreateEventRunsheets);

// Global view scope with MNL-only edit scope verifies CreateEventForm uses edit scope.
const editorUser = {
  rolesMap: { editor: ['editor-1'], viewer: ['editor-1'] },
  access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['MNL'] },
} as any;

const viewerUser = {
  rolesMap: { viewer: ['viewer-1'] },
  access: { runsheetCampuses: ['MNL'] },
} as any;

function wrapWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe('Create mode switcher and grouped home list', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanUserEdit.mockImplementation((user) => Boolean(user?.rolesMap?.editor?.length));
    jest.mocked(hasFullEditorRole).mockReturnValue(true);
    mockGetChannels.mockResolvedValue({ success: true, channels: [] });
    mockGetDetails.mockImplementation(async (channelId) => ({
      success: true,
      data: {
        channelId,
        name: `MNL Good Friday // April 3, 2099 // ${channelId === 801 ? '9AM' : '11:30AM'}`,
        subtitle: '',
        startTime: '',
        columnMetadata: undefined,
        contentChannelTypeId: 13,
        columns: [],
        items: [],
      },
    }));
    mockSearchEvents.mockResolvedValue({ success: true, matches: [] });
  });

  it('offers Sunday/scheduled service (default) and Special event limited to edit scope on /create', async () => {
    wrapWithQuery(<RunsheetManager user={editorUser} initialShowCreate={true} />);

    const serviceBtn = screen.getByRole('button', { name: /sunday\/scheduled service/i });
    const eventBtn = screen.getByRole('button', { name: /special event/i });

    expect(serviceBtn).toHaveAttribute('aria-pressed', 'true');
    expect(eventBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('sunday-service-form')).toBeInTheDocument();

    fireEvent.click(eventBtn);
    expect(eventBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('sunday-service-form')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /create special event/i })).toBeInTheDocument();

    const campusSelect = screen.getByLabelText(/^campus$/i) as HTMLSelectElement;
    expect(Array.from(campusSelect.options).map((o) => o.value)).toEqual(['MNL']);
  });

  it('creates a multi-session special event, opens the first session, and shows both sessions grouped on Home', async () => {
    jest.useFakeTimers();
    try {
      const createdSessions = [
        { time: '9AM', title: 'MNL Good Friday // April 3, 2099 // 9AM', status: 'created' as const, id: 801 },
        { time: '11:30AM', title: 'MNL Good Friday // April 3, 2099 // 11:30AM', status: 'created' as const, id: 802 },
      ];
      mockCreateEventRunsheets.mockResolvedValueOnce({ success: true, sessions: createdSessions });
      // Initial fetch returns empty; keep post-invalidation refetches pending so Home
      // proves handleRunsheetCreated optimistically inserted all additionalChannels into cache.
      mockGetChannels
        .mockResolvedValueOnce({ success: true, channels: [] })
        .mockImplementation(() => new Promise(() => {}));

      wrapWithQuery(<RunsheetManager user={editorUser} initialShowCreate={true} />);

      fireEvent.click(screen.getByRole('button', { name: /special event/i }));
      fireEvent.change(screen.getByLabelText(/date/i), { target: { value: '2099-04-03' } });
      fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Good Friday' } });

      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      await waitFor(() => expect(screen.getByTestId('event-match-empty')).toBeInTheDocument());

      fireEvent.click(screen.getByRole('button', { name: /add session/i }));
      fireEvent.change(screen.getByLabelText(/session 2 time/i), { target: { value: '11:30AM' } });
      fireEvent.click(screen.getByRole('button', { name: /create 2 runsheets/i }));

      await waitFor(() => expect(mockGetDetails).toHaveBeenCalledWith(801));
      expect(await screen.findByTestId('runsheet-editor')).toHaveAttribute('data-channel-id', '801');

      // Return Home and verify both sessions appear grouped together.
      fireEvent.click(screen.getByTitle('Back to home'));
      const groupCard = await screen.findByTestId('runsheet-event-group-MNL:2099-04-03:good friday');
      expect(within(groupCard).getByTestId('runsheet-card-801')).toBeInTheDocument();
      expect(within(groupCard).getByTestId('runsheet-card-802')).toBeInTheDocument();

      // Reopening Create resets back to Sunday/scheduled service.
      fireEvent.click(screen.getByRole('button', { name: /create new runsheet/i }));
      expect(screen.getByRole('button', { name: /sunday\/scheduled service/i })).toHaveAttribute('aria-pressed', 'true');
    } finally {
      jest.useRealTimers();
    }
  });

  it('opens an existing matched runsheet directly from CreateEventForm inside RunsheetManager', async () => {
    jest.useFakeTimers();
    try {
      mockSearchEvents.mockResolvedValueOnce({
        success: true,
        matches: [
          {
            key: 'runsheet:MNL:2099-04-03:good friday',
            source: 'runsheet',
            campus: 'MNL',
            date: '2099-04-03',
            title: 'MNL Good Friday',
            normalizedTitle: 'good friday',
            venue: null,
            score: 1,
            titleScore: 1,
            dateScore: 1,
            dateDistanceDays: 0,
            sessions: [
              {
                time: '9AM',
                normalizedTime: '9AM',
                timeSignature: '09:00:00',
                hasRunsheet: true,
                channelId: 501,
                channelName: 'MNL Good Friday // April 3, 2099 // 9AM',
              },
            ],
          },
        ],
      });

      wrapWithQuery(<RunsheetManager user={editorUser} initialShowCreate={true} />);
      fireEvent.click(screen.getByRole('button', { name: /special event/i }));
      fireEvent.change(screen.getByLabelText(/date/i), { target: { value: '2099-04-03' } });
      fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Good Friday' } });

      await act(async () => {
        jest.advanceTimersByTime(300);
      });

      const openBtn = await screen.findByRole('button', { name: /open mnl good friday 9am/i });
      fireEvent.click(openBtn);

      await waitFor(() => expect(mockGetDetails).toHaveBeenCalledWith(501));
      expect(await screen.findByTestId('runsheet-editor')).toHaveAttribute('data-channel-id', '501');
      expect(screen.queryByRole('heading', { name: /create special event/i })).not.toBeInTheDocument();
      expect(mockPush).toHaveBeenCalledWith('/501', { scroll: false });
    } finally {
      jest.useRealTimers();
    }
  });

  it('shows no create controls to viewers and redirects them home from /create', async () => {
    wrapWithQuery(<RunsheetManager user={viewerUser} initialShowCreate={true} />);

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/', { scroll: false }));
    expect(screen.queryByRole('button', { name: /sunday\/scheduled service/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /special event/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create new runsheet/i })).not.toBeInTheDocument();
  });

  it('groups multi-session event runsheets together on the home list and keeps single-session cards standalone', () => {
    const onSelectChannel = jest.fn();
    wrapWithQuery(
      <RunsheetLandingView
        channels={[
          { id: 901, name: 'MNL Good Friday // April 3, 2099 // 9AM', time: '9AM' },
          { id: 902, name: 'MNL Good Friday // April 3, 2099 // 11:30AM', time: '11:30AM' },
          { id: 903, name: 'MNL Prayer Night // April 10, 2099 // 7PM', time: '7PM' },
        ]}
        isLoading={false}
        canEdit={true}
        showArchived={false}
        onSelectChannel={onSelectChannel}
        runsheetCampuses={['MNL']}
      />,
    );

    const groupCard = screen.getByTestId('runsheet-event-group-MNL:2099-04-03:good friday');
    expect(within(groupCard).getByText('MNL Good Friday')).toBeInTheDocument();
    expect(within(groupCard).getByText('2 sessions')).toBeInTheDocument();

    const session1Btn = within(groupCard).getByTestId('runsheet-card-901');
    const session2Btn = within(groupCard).getByTestId('runsheet-card-902');
    fireEvent.click(session1Btn);
    fireEvent.click(session2Btn);

    expect(onSelectChannel).toHaveBeenNthCalledWith(1, 901);
    expect(onSelectChannel).toHaveBeenNthCalledWith(2, 902);

    // Single-session event renders as its own standalone card, not a group card.
    expect(screen.queryByTestId('runsheet-event-group-MNL:2099-04-10:prayer night')).not.toBeInTheDocument();
    const singleCard = screen.getByTestId('runsheet-card-903');
    fireEvent.click(singleCard);
    expect(onSelectChannel).toHaveBeenNthCalledWith(3, 903);
  });

  it('never groups Sunday or scheduled service channels into an N sessions card, even with the same name and date', () => {
    const onSelectChannel = jest.fn();
    wrapWithQuery(
      <RunsheetLandingView
        channels={[
          // Sunday services (April 5, 2099 is a Sunday)
          { id: 1001, name: 'MNL Crowne // April 5, 2099 // 9AM', time: '9AM' },
          { id: 1002, name: 'MNL Crowne // April 5, 2099 // 11:30AM', time: '11:30AM' },
          // Scheduled Kids, Youth, and Grow channels with same name and date
          { id: 1003, name: 'MNL Crowne - Kids // April 5, 2099 // 9AM', time: '9AM' },
          { id: 1004, name: 'MNL Crowne - Kids // April 5, 2099 // 11:30AM', time: '11:30AM' },
          { id: 1005, name: 'MNL Youth // April 3, 2099 // 5PM', time: '5PM' },
          { id: 1006, name: 'MNL Youth // April 3, 2099 // 7PM', time: '7PM' },
          { id: 1007, name: 'MNL Grow - Bible Essentials // April 7, 2099 // 7PM', time: '7PM' },
          { id: 1008, name: 'MNL Grow - Bible Essentials // April 7, 2099 // 8:30PM', time: '8:30PM' },
          // Multi-session special event on a non-Sunday (April 3, 2099 is Friday)
          { id: 1009, name: 'MNL Good Friday // April 3, 2099 // 9AM', time: '9AM' },
          { id: 1010, name: 'MNL Good Friday // April 3, 2099 // 11:30AM', time: '11:30AM' },
        ]}
        isLoading={false}
        canEdit={true}
        showArchived={false}
        onSelectChannel={onSelectChannel}
        runsheetCampuses={['MNL']}
      />,
    );

    // Sunday and scheduled service channels never collapse into a group card.
    expect(screen.queryByTestId('runsheet-event-group-MNL:2099-04-05:crowne')).not.toBeInTheDocument();
    expect(screen.queryByTestId('runsheet-event-group-MNL:2099-04-05:crowne kids')).not.toBeInTheDocument();
    expect(screen.queryByTestId('runsheet-event-group-MNL:2099-04-03:youth')).not.toBeInTheDocument();
    expect(screen.queryByTestId('runsheet-event-group-MNL:2099-04-07:grow bible essentials')).not.toBeInTheDocument();

    // Only the special-event group renders an "N sessions" badge.
    expect(screen.getAllByText(/\d+ sessions/i)).toHaveLength(1);
    const eventGroupCard = screen.getByTestId('runsheet-event-group-MNL:2099-04-03:good friday');
    expect(within(eventGroupCard).getByText('2 sessions')).toBeInTheDocument();

    // Both same-name Sunday service channels render as separate clickable cards.
    const sunday9am = screen.getByTestId('runsheet-card-1001');
    const sunday1130am = screen.getByTestId('runsheet-card-1002');
    expect(sunday9am.closest('[data-testid^="runsheet-event-group-"]')).toBeNull();
    expect(sunday1130am.closest('[data-testid^="runsheet-event-group-"]')).toBeNull();

    fireEvent.click(sunday9am);
    fireEvent.click(sunday1130am);
    expect(onSelectChannel).toHaveBeenNthCalledWith(1, 1001);
    expect(onSelectChannel).toHaveBeenNthCalledWith(2, 1002);
  });

  it('orders sessions chronologically inside a grouped card even for archived past special events', () => {
    wrapWithQuery(
      <RunsheetLandingView
        channels={[
          { id: 2002, name: 'MNL Good Friday // April 3, 2025 // 7PM', time: '7PM' },
          { id: 2001, name: 'MNL Good Friday // April 3, 2025 // 9AM', time: '9AM' },
        ]}
        isLoading={false}
        canEdit={true}
        showArchived={true}
        onSelectChannel={jest.fn()}
        runsheetCampuses={['MNL']}
      />,
    );

    const groupCard = screen.getByTestId('runsheet-event-group-MNL:2025-04-03:good friday');
    const sessionButtons = within(groupCard).getAllByRole('button');
    expect(sessionButtons.map((b) => b.getAttribute('data-channel-id'))).toEqual(['2001', '2002']);
  });
});
