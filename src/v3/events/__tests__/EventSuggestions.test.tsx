/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';

jest.mock('@/v3/events/events.css', () => ({}));
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { V3EventSuggestionsPanel, type V3EventSuggestionsPanelProps } from '@/v3/events/EventForms';
import { listEventSuggestions, resolveEventSuggestion } from '@/server-actions/eventSuggestions';
import type { EventSuggestion } from '@/lib/eventSuggestions';

jest.mock('@/server-actions/eventSuggestions', () => ({
  suggestEvent: jest.fn(),
  listEventSuggestions: jest.fn(),
  resolveEventSuggestion: jest.fn(),
}));
jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));
const mockList = jest.mocked(listEventSuggestions);
const mockResolve = jest.mocked(resolveEventSuggestion);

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

// The panel gets its server actions as props.
function EventSuggestionsPanel(props: Omit<V3EventSuggestionsPanelProps, 'actions'>) {
  return (
    <V3EventSuggestionsPanel
      {...props}
      actions={{ listEventSuggestions: mockList, resolveEventSuggestion: mockResolve }}
    />
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockResolvedValue({ success: true, suggestions: [] });
});

describe('editor reviews suggestions', () => {
  describe('review panel', () => {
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

});

describe('review panel outcomes', () => {
  it('confirms a dismiss inline and never raises a toast', async () => {
    mockList.mockResolvedValue({ success: true, suggestions: [suggestion()] });
    mockResolve.mockResolvedValue({ success: true, suggestion: suggestion({ status: 'dismissed' }) });
    render(<EventSuggestionsPanel campuses={['MNL']} />);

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
    render(<EventSuggestionsPanel campuses={['MNL']} />);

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
    render(<EventSuggestionsPanel campuses={['MNL']} />);

    fireEvent.click(await screen.findByRole('button', { name: /accept good friday/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('a newer suggestion for this event is now pending');
    expect(toast.error).not.toHaveBeenCalled();
  });
});
