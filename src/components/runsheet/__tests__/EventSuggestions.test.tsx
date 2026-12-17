/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';

jest.mock('@/v3/events/events.css', () => ({}));
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';
import { RunsheetManager } from '@/components/runsheet/RunsheetManager';
import { RunsheetLandingView } from '@/components/runsheet/RunsheetLandingView';
import toast from 'react-hot-toast';
import { EventSuggestionsPanel, type EventSuggestionsPanelProps } from '@/components/runsheet/EventSuggestionsPanel';
import { V3EventSuggestionsPanel } from '@/v3/events/EventForms';
import { canUserEditRunsheet, hasFullEditorRole } from '@/lib/permissions';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import {
  listEventSuggestions,
  resolveEventSuggestion,
  suggestEvent,
} from '@/server-actions/eventSuggestions';
import type { EventSuggestion } from '@/lib/eventSuggestions';
import type { EventMatch } from '@/lib/runsheetEvents';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@auth0/nextjs-auth0', () => ({ getSession: jest.fn().mockResolvedValue(null) }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn().mockResolvedValue({}) }));
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPost: jest.fn() }));
jest.mock('@/lib/permissions', () => ({
  canUserEditRunsheet: jest.fn(),
  hasFullEditorRole: jest.fn(),
}));
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels', () => ({
  rockGetAvailableRunsheetChannels: jest.fn(),
}));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({
  rockGetRunsheetDetails: jest.fn(),
}));
jest.mock('@/server-actions/rockSearchEvents', () => ({
  rockSearchEvents: jest.fn(),
}));
jest.mock('@/server-actions/rockCreateEventRunsheets', () => ({
  rockCreateEventRunsheets: jest.fn(),
}));
jest.mock('@/server-actions/eventSuggestions', () => ({
  suggestEvent: jest.fn(),
  listEventSuggestions: jest.fn(),
  resolveEventSuggestion: jest.fn(),
}));
jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));
jest.mock('@/components/runsheet/CreateRunsheetForm', () => ({
  CreateRunsheetForm: () => <div data-testid="sunday-service-form" />,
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
const mockFullEditor = jest.mocked(hasFullEditorRole);
const mockGetChannels = jest.mocked(rockGetAvailableRunsheetChannels);
const mockGetDetails = jest.mocked(rockGetRunsheetDetails);
const mockSearchEvents = jest.mocked(rockSearchEvents);
const mockSuggest = jest.mocked(suggestEvent);
const mockList = jest.mocked(listEventSuggestions);
const mockResolve = jest.mocked(resolveEventSuggestion);

// Global view with MNL-only edit scope: reviews MNL suggestions only.
const editorUser = {
  rolesMap: { editor: ['editor-1'], viewer: ['editor-1'] },
  access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['MNL'] },
} as any;

const viewerUser = {
  rolesMap: { viewer: ['viewer-1'] },
  access: { runsheetCampuses: ['MNL'] },
} as any;

function suggestion(overrides: Partial<EventSuggestion> = {}): EventSuggestion {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    campus: 'MNL',
    title: 'Good Friday',
    date: '2099-04-03',
    sessions: ['9AM', '11:30AM'],
    venue: 'Main Auditorium',
    source: 'runsheet',
    sourceRef: null,
    status: 'pending',
    suggestedByPersonId: 7,
    resolvedByPersonId: null,
    createdRunsheetIds: [],
    createdAt: '2099-03-01T00:00:00.000Z',
    updatedAt: '2099-03-01T00:00:00.000Z',
    resolvedAt: null,
    ...overrides,
  };
}

const rockMatch: EventMatch = {
  key: 'rock:MNL:2099-04-03:prayer night',
  source: 'rock',
  campus: 'MNL',
  date: '2099-04-03',
  title: 'Prayer Night',
  normalizedTitle: 'prayer night',
  venue: null,
  score: 1,
  titleScore: 1,
  dateScore: 1,
  dateDistanceDays: 0,
  sessions: [
    { time: '7PM', normalizedTime: '7PM', timeSignature: '19:00:00', hasRunsheet: false, scheduleId: 42 },
  ],
};

// The V3 panel shares the hook; it gets the same server actions as props.
function V3Panel(props: EventSuggestionsPanelProps) {
  return (
    <V3EventSuggestionsPanel
      {...props}
      actions={{ listEventSuggestions: mockList, resolveEventSuggestion: mockResolve }}
    />
  );
}

function wrapWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCanUserEdit.mockImplementation((user) => Boolean(user?.rolesMap?.editor?.length));
  mockFullEditor.mockImplementation((user) => Boolean(user?.rolesMap?.editor?.length));
  mockGetChannels.mockResolvedValue({ success: true, channels: [] });
  mockGetDetails.mockImplementation(async (channelId) => ({
    success: true,
    data: {
      channelId,
      name: `MNL Good Friday // April 3, 2099 // 9AM`,
      subtitle: '',
      startTime: '',
      columnMetadata: undefined,
      contentChannelTypeId: 13,
      columns: [],
      items: [],
    },
  }));
  mockSearchEvents.mockResolvedValue({ success: true, matches: [] });
  mockList.mockResolvedValue({ success: true, suggestions: [] });
});

describe('viewer suggests an event', () => {
  it('sends a typed suggestion and confirms, with no create or accept controls', async () => {
    mockSuggest.mockResolvedValue({ success: true, suggestion: suggestion({ title: 'Prayer Night' }) });
    wrapWithQuery(<RunsheetManager user={viewerUser} />);

    fireEvent.click(await screen.findByRole('button', { name: /suggest one/i }));
    fireEvent.change(screen.getByLabelText(/^date$/i), { target: { value: '2099-04-03' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer Night' } });
    fireEvent.change(screen.getByLabelText(/session times/i), { target: { value: '7PM, 9:00 pm' } });
    fireEvent.change(screen.getByLabelText(/venue/i), { target: { value: 'Main Auditorium' } });
    fireEvent.click(screen.getByRole('button', { name: /^suggest this event$/i }));

    await waitFor(() =>
      expect(mockSuggest).toHaveBeenCalledWith({
        campus: 'MNL',
        title: 'Prayer Night',
        date: '2099-04-03',
        sessionTimes: ['7PM', '9:00 pm'],
        venue: 'Main Auditorium',
        source: 'runsheet',
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(/MNL editors will review "Prayer Night"/);

    expect(screen.queryByRole('button', { name: /create new runsheet/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /accept/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('event-suggestions-panel')).not.toBeInTheDocument();
    expect(mockList).not.toHaveBeenCalled();
  });

  it('suggests a Rock occurrence from the live match list with its schedule and times', async () => {
    mockSearchEvents.mockResolvedValue({ success: true, matches: [rockMatch] });
    mockSuggest.mockResolvedValue({ success: true, existing: true, suggestion: suggestion({ title: 'Prayer Night' }) });
    wrapWithQuery(<RunsheetManager user={viewerUser} />);

    fireEvent.click(await screen.findByRole('button', { name: /suggest one/i }));
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer' } });

    const suggestBtn = await screen.findByRole('button', { name: /suggest this event: prayer night/i });
    fireEvent.click(suggestBtn);

    await waitFor(() =>
      expect(mockSuggest).toHaveBeenCalledWith({
        campus: 'MNL',
        title: 'Prayer Night',
        date: '2099-04-03',
        sessionTimes: ['7PM'],
        venue: undefined,
        source: 'rock',
        sourceRef: '42',
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(/already awaiting review by MNL editors/);
  });

  it('says an existing pending suggestion keeps its original details when new times and venue are typed', async () => {
    mockSuggest.mockResolvedValue({
      success: true,
      existing: true,
      suggestion: suggestion({ title: 'Prayer Night', sessions: ['7PM'], venue: null }),
    });
    wrapWithQuery(<RunsheetManager user={viewerUser} />);

    fireEvent.click(await screen.findByRole('button', { name: /suggest one/i }));
    fireEvent.change(screen.getByLabelText(/^date$/i), { target: { value: '2099-04-03' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer Night' } });
    fireEvent.change(screen.getByLabelText(/session times/i), { target: { value: '7PM, 9:00 pm' } });
    fireEvent.change(screen.getByLabelText(/venue/i), { target: { value: 'Main Auditorium' } });
    fireEvent.click(screen.getByRole('button', { name: /^suggest this event$/i }));

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(/"Prayer Night" is already awaiting review by MNL editors/),
    );
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(/session times and venue you just entered were not added/i);
    expect(status).not.toHaveTextContent(/suggestion sent/i);
  });

  it('shows the server error and keeps the button for a retry when a suggestion fails', async () => {
    mockSearchEvents.mockResolvedValue({ success: true, matches: [rockMatch] });
    mockSuggest.mockResolvedValueOnce({ success: false, error: 'Event suggestions are unavailable right now.' });
    mockSuggest.mockResolvedValueOnce({ success: true, suggestion: suggestion({ title: 'Prayer Night' }) });
    wrapWithQuery(<RunsheetManager user={viewerUser} />);

    fireEvent.click(await screen.findByRole('button', { name: /suggest one/i }));
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer' } });
    fireEvent.click(await screen.findByRole('button', { name: /suggest this event: prayer night/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Event suggestions are unavailable right now.');
    fireEvent.click(screen.getByRole('button', { name: /suggest this event: prayer night/i }));
    await waitFor(() => expect(mockSuggest).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('status')).toHaveTextContent(/editors will review/);
  });

  it('blocks submit until the times are valid and never calls the action for invalid input', () => {
    wrapWithQuery(
      <RunsheetLandingView
        channels={[]}
        isLoading={false}
        canEdit={false}
        showArchived={false}
        onSelectChannel={jest.fn()}
        runsheetCampuses={['MNL']}
        suggestCampuses={['MNL']}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /suggest one/i }));
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer Night' } });
    const submit = screen.getByRole('button', { name: /^suggest this event$/i });
    expect(submit).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/session times/i), { target: { value: '7PM, later' } });
    expect(screen.getByText(/"later" is not a valid time/i)).toBeInTheDocument();
    expect(submit).toBeDisabled();
    fireEvent.submit(screen.getByTestId('suggest-event-form'));
    expect(mockSuggest).not.toHaveBeenCalled();
  });

  it('opens an existing runsheet found while searching', async () => {
    const onSelectChannel = jest.fn();
    mockSearchEvents.mockResolvedValue({
      success: true,
      matches: [
        {
          ...rockMatch,
          key: 'runsheet:MNL:2099-04-03:prayer night',
          source: 'runsheet',
          sessions: [
            { time: '7PM', normalizedTime: '7PM', timeSignature: '19:00:00', hasRunsheet: true, channelId: 77, channelName: 'MNL Prayer Night // April 3, 2099 // 7PM' },
          ],
        },
      ],
    });
    wrapWithQuery(
      <RunsheetLandingView
        channels={[]}
        isLoading={false}
        canEdit={false}
        showArchived={false}
        onSelectChannel={onSelectChannel}
        runsheetCampuses={['MNL']}
        suggestCampuses={['MNL']}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /suggest one/i }));
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer' } });
    fireEvent.click(await screen.findByRole('button', { name: /open prayer night 7pm/i }));
    expect(onSelectChannel).toHaveBeenCalledWith(77);
    expect(screen.queryByRole('button', { name: /suggest this event: /i })).not.toBeInTheDocument();
  });
});

describe('RunsheetManager follows the shared event permission rule', () => {
  // A Grow editor can edit runsheets and has an edit campus, but is not a full editor: suggest only.
  const growEditorUser = {
    rolesMap: { growEditor: ['grow-1'] },
    access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'], campusIds: [1] },
    contact: { campusId: 1 },
  } as any;

  it('gives a Grow editor the suggest entry, and no Special event create or suggestion review', async () => {
    mockCanUserEdit.mockReturnValue(true);
    mockFullEditor.mockReturnValue(false);
    mockList.mockResolvedValue({ success: true, suggestions: [suggestion()] });
    const create = wrapWithQuery(<RunsheetManager user={growEditorUser} initialShowCreate />);
    // Create opens on the runsheet form with no Special event choice.
    expect(await screen.findByTestId('sunday-service-form')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^special event$/i })).not.toBeInTheDocument();
    create.unmount();

    wrapWithQuery(<RunsheetManager user={growEditorUser} />);
    expect(await screen.findByRole('button', { name: /suggest one/i })).toBeInTheDocument();
    expect(screen.queryByTestId('event-suggestions-panel')).not.toBeInTheDocument();
    expect(mockList).not.toHaveBeenCalled();
  });
});

describe('editor reviews suggestions', () => {
  it('lists only reviewable campuses and accepting opens the first created session', async () => {
    mockList.mockResolvedValue({ success: true, suggestions: [suggestion()] });
    mockResolve.mockResolvedValue({
      success: true,
      suggestion: suggestion({ status: 'accepted', createdRunsheetIds: [801, 802] }),
      sessions: [
        { time: '9AM', title: 'MNL Good Friday // April 3, 2099 // 9AM', status: 'created', id: 801 },
        { time: '11:30AM', title: 'MNL Good Friday // April 3, 2099 // 11:30AM', status: 'created', id: 802 },
      ],
    });
    wrapWithQuery(<RunsheetManager user={editorUser} />);

    const row = await screen.findByTestId('event-suggestion-11111111-1111-4111-8111-111111111111');
    expect(mockList).toHaveBeenCalledTimes(1);
    expect(mockList).toHaveBeenCalledWith({ campus: 'MNL' });
    expect(within(row).getByText('Good Friday')).toBeInTheDocument();
    expect(within(row).getByText('9AM, 11:30AM')).toBeInTheDocument();
    // Editors create directly; the viewer suggest form is not offered.
    expect(screen.queryByRole('button', { name: /suggest one/i })).not.toBeInTheDocument();

    fireEvent.click(within(row).getByRole('button', { name: /accept good friday/i }));

    expect(mockResolve).toHaveBeenCalledWith({ id: '11111111-1111-4111-8111-111111111111', action: 'accept' });
    await waitFor(() => expect(mockGetDetails).toHaveBeenCalledWith(801));
    expect(await screen.findByTestId('runsheet-editor')).toHaveAttribute('data-channel-id', '801');
  });

  describe.each([
    ['classic', EventSuggestionsPanel],
    ['V3', V3Panel],
  ] as const)('review panel (%s)', (_variant, EventSuggestionsPanel) => {
    it('dismisses a suggestion and removes it without opening anything', async () => {
      const onAccepted = jest.fn();
      mockList.mockResolvedValue({ success: true, suggestions: [suggestion()] });
      mockResolve.mockResolvedValue({ success: true, suggestion: suggestion({ status: 'dismissed' }) });
      render(<EventSuggestionsPanel campuses={['MNL']} onAccepted={onAccepted} />);

      fireEvent.click(await screen.findByRole('button', { name: /dismiss good friday/i }));

      expect(mockResolve).toHaveBeenCalledWith({ id: '11111111-1111-4111-8111-111111111111', action: 'dismiss' });
      await waitFor(() => expect(screen.queryByTestId('event-suggestions-panel')).not.toBeInTheDocument());
      expect(onAccepted).not.toHaveBeenCalled();
    });

    it('keeps the row with an error when the accept fails so it can be retried', async () => {
      const onAccepted = jest.fn();
      mockList.mockResolvedValue({ success: true, suggestions: [suggestion()] });
      mockResolve.mockResolvedValue({
        success: false,
        suggestion: suggestion(),
        sessions: [{ time: '9AM', title: 't', status: 'failed', error: 'boom' }],
        error: 'Some runsheets could not be created. Please try again.',
      });
      render(<EventSuggestionsPanel campuses={['MNL']} onAccepted={onAccepted} />);

      fireEvent.click(await screen.findByRole('button', { name: /accept good friday/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Some runsheets could not be created');
      expect(screen.getByTestId('event-suggestion-11111111-1111-4111-8111-111111111111')).toBeInTheDocument();
      expect(onAccepted).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: /accept good friday/i })).toBeEnabled();
    });

    it('drops a suggestion that was superseded and reloads the pending list', async () => {
      mockList.mockResolvedValueOnce({ success: true, suggestions: [suggestion()] });
      mockList.mockResolvedValueOnce({
        success: true,
        suggestions: [suggestion({ id: '22222222-2222-4222-8222-222222222222' })],
      });
      mockResolve.mockResolvedValue({
        success: false,
        suggestion: suggestion({ status: 'dismissed' }),
        error: 'a newer suggestion for this event is now pending',
      });
      render(<EventSuggestionsPanel campuses={['MNL']} />);

      fireEvent.click(await screen.findByRole('button', { name: /accept good friday/i }));

      expect(await screen.findByTestId('event-suggestion-22222222-2222-4222-8222-222222222222')).toBeInTheDocument();
      expect(screen.queryByTestId('event-suggestion-11111111-1111-4111-8111-111111111111')).not.toBeInTheDocument();
    });

    it('resolves only one suggestion at a time and ignores a second click while one is running', async () => {
      let finish!: (v: Awaited<ReturnType<typeof resolveEventSuggestion>>) => void;
      mockList.mockResolvedValue({ success: true, suggestions: [suggestion()] });
      mockResolve.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
      render(<EventSuggestionsPanel campuses={['MNL']} />);

      const accept = await screen.findByRole('button', { name: /accept good friday/i });
      fireEvent.click(accept);
      fireEvent.click(accept);
      expect(mockResolve).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: /dismiss good friday/i })).toBeDisabled();

      await act(async () => {
        finish({ success: true, suggestion: suggestion({ status: 'dismissed' }) });
      });
    });

    it('hides when suggestions are unavailable, empty, or no campus is reviewable', async () => {
      mockList.mockResolvedValue({ success: false, suggestions: [], error: 'Event suggestions are unavailable right now.' });
      const { unmount } = render(<EventSuggestionsPanel campuses={['MNL']} />);
      await waitFor(() => expect(mockList).toHaveBeenCalledTimes(1));
      await act(async () => {});
      expect(screen.queryByTestId('event-suggestions-panel')).not.toBeInTheDocument();
      unmount();

      mockList.mockResolvedValue({ success: true, suggestions: [] });
      const second = render(<EventSuggestionsPanel campuses={['MNL']} />);
      await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
      await act(async () => {});
      expect(screen.queryByTestId('event-suggestions-panel')).not.toBeInTheDocument();
      second.unmount();

      mockList.mockRejectedValue(new Error('network'));
      const third = render(<EventSuggestionsPanel campuses={['BNE']} />);
      await waitFor(() => expect(mockList).toHaveBeenCalledTimes(3));
      await act(async () => {});
      expect(screen.queryByTestId('event-suggestions-panel')).not.toBeInTheDocument();
      third.unmount();

      render(<EventSuggestionsPanel campuses={[]} />);
      expect(mockList).toHaveBeenCalledTimes(3);
    });

  });

  it('shows the panel only for the campus in view on the home screen', async () => {
    mockList.mockResolvedValue({ success: true, suggestions: [suggestion()] });
    const props = {
      channels: [],
      isLoading: false,
      canEdit: true,
      showArchived: false,
      onSelectChannel: jest.fn(),
      reviewCampuses: ['MNL' as const],
    };
    const { unmount } = wrapWithQuery(<RunsheetLandingView {...props} runsheetCampuses={['MNL']} />);
    expect(await screen.findByTestId('event-suggestions-panel')).toBeInTheDocument();
    unmount();

    mockList.mockClear();
    // A global viewer who switched to a campus they cannot edit sees no panel.
    wrapWithQuery(<RunsheetLandingView {...props} runsheetCampuses={['ALL']} homeCampus="BNE" />);
    await screen.findByText(/select a runsheet/i);
    expect(screen.queryByTestId('event-suggestions-panel')).not.toBeInTheDocument();
    expect(mockList).not.toHaveBeenCalled();
  });
});

describe('classic review panel outcomes', () => {
  it('confirms a dismiss with the classic toast', async () => {
    mockList.mockResolvedValue({ success: true, suggestions: [suggestion()] });
    mockResolve.mockResolvedValue({ success: true, suggestion: suggestion({ status: 'dismissed' }) });
    render(<EventSuggestionsPanel campuses={['MNL']} />);

    fireEvent.click(await screen.findByRole('button', { name: /dismiss good friday/i }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Dismissed "Good Friday".'));
  });
});

describe('V3 review panel outcomes', () => {
  it('confirms a dismiss inline and never raises the classic toast', async () => {
    mockList.mockResolvedValue({ success: true, suggestions: [suggestion()] });
    mockResolve.mockResolvedValue({ success: true, suggestion: suggestion({ status: 'dismissed' }) });
    render(<V3Panel campuses={['MNL']} />);

    fireEvent.click(await screen.findByRole('button', { name: /dismiss good friday/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Dismissed "Good Friday".');
    expect(screen.queryByTestId('event-suggestions-panel')).not.toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('clears the last outcome note when the next suggestion is resolved', async () => {
    mockList.mockResolvedValue({
      success: true,
      suggestions: [suggestion(), suggestion({ id: '22222222-2222-4222-8222-222222222222', title: 'Prayer Night' })],
    });
    mockResolve
      .mockResolvedValueOnce({ success: true, suggestion: suggestion({ status: 'dismissed' }) })
      .mockResolvedValueOnce({ success: false, suggestion: suggestion(), error: 'Some runsheets could not be created.' });
    render(<V3Panel campuses={['MNL']} />);

    fireEvent.click(await screen.findByRole('button', { name: /dismiss good friday/i }));
    expect(await screen.findByText('Dismissed "Good Friday".')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /accept prayer night/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Some runsheets could not be created.');
    expect(screen.queryByText('Dismissed "Good Friday".')).not.toBeInTheDocument();
  });

  it('reports a superseded suggestion inline as an alert', async () => {
    mockList.mockResolvedValueOnce({ success: true, suggestions: [suggestion()] });
    mockList.mockResolvedValueOnce({ success: true, suggestions: [] });
    mockResolve.mockResolvedValue({
      success: false,
      suggestion: suggestion({ status: 'dismissed' }),
      error: 'a newer suggestion for this event is now pending',
    });
    render(<V3Panel campuses={['MNL']} />);

    fireEvent.click(await screen.findByRole('button', { name: /accept good friday/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('a newer suggestion for this event is now pending');
    expect(toast.error).not.toHaveBeenCalled();
  });
});
