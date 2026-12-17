/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';

jest.mock('@/v3/events/events.css', () => ({}));
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { EventSuggestion } from '@/lib/eventSuggestions';
import type { EventMatch } from '@/lib/runsheetEvents';
import { V3SuggestEventForm } from '@/v3/events/EventForms';
import type { SuggestEventActions } from '@/v3/events/useSuggestEvent';

/** The V3 suggest form: the same flows the classic suggest form is tested for, with fake actions. */
const searchEvents = jest.fn() as jest.MockedFunction<SuggestEventActions['searchEvents']>;
const suggestEvent = jest.fn() as jest.MockedFunction<SuggestEventActions['suggestEvent']>;
const actions: SuggestEventActions = { searchEvents, suggestEvent };

function suggestion(overrides: Partial<EventSuggestion> = {}): EventSuggestion {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    campus: 'MNL',
    title: 'Good Friday',
    date: '2099-04-03',
    sessions: ['9AM'],
    venue: null,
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
  sessions: [{ time: '7PM', normalizedTime: '7PM', timeSignature: '19:00:00', hasRunsheet: false, scheduleId: 42 }],
};

function renderForm(onOpenSession = jest.fn(), campuses: Array<'MNL' | 'BNE' | 'SEL'> = ['MNL']) {
  render(<V3SuggestEventForm campuses={campuses} onOpenSession={onOpenSession} actions={actions} />);
  return onOpenSession;
}

beforeEach(() => {
  jest.clearAllMocks();
  searchEvents.mockResolvedValue({ success: true, matches: [] });
});

describe('V3SuggestEventForm', () => {
  it('sends a typed suggestion and confirms inline', async () => {
    suggestEvent.mockResolvedValue({ success: true, suggestion: suggestion({ title: 'Prayer Night' }) });
    renderForm();

    fireEvent.change(screen.getByLabelText(/^date$/i), { target: { value: '2099-04-03' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer Night' } });
    fireEvent.change(screen.getByLabelText(/session times/i), { target: { value: '7PM, 9:00 pm' } });
    fireEvent.change(screen.getByLabelText(/venue/i), { target: { value: 'Main Auditorium' } });
    fireEvent.click(screen.getByRole('button', { name: /^suggest this event$/i }));

    await waitFor(() =>
      expect(suggestEvent).toHaveBeenCalledWith({
        campus: 'MNL',
        title: 'Prayer Night',
        date: '2099-04-03',
        sessionTimes: ['7PM', '9:00 pm'],
        venue: 'Main Auditorium',
        source: 'runsheet',
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(/MNL editors will review "Prayer Night"/);
    expect(screen.getByLabelText(/event title/i)).toHaveValue('');
  });

  it('suggests a Rock occurrence from the live match list with its schedule and times', async () => {
    searchEvents.mockResolvedValue({ success: true, matches: [rockMatch] });
    suggestEvent.mockResolvedValue({ success: true, existing: true, suggestion: suggestion({ title: 'Prayer Night' }) });
    renderForm();

    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer' } });
    fireEvent.click(await screen.findByRole('button', { name: /suggest this one: prayer night/i }));

    await waitFor(() =>
      expect(suggestEvent).toHaveBeenCalledWith({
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

  it('shows the visible label "Suggest this event" once when a Rock match is listed', async () => {
    searchEvents.mockResolvedValue({ success: true, matches: [rockMatch] });
    renderForm();

    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer' } });
    await screen.findByRole('button', { name: /suggest this one: prayer night/i });
    expect(screen.getAllByText('Suggest this event')).toHaveLength(1);
  });

  it('says an existing pending suggestion keeps its original details when new times and venue are typed', async () => {
    suggestEvent.mockResolvedValue({
      success: true,
      existing: true,
      suggestion: suggestion({ title: 'Prayer Night', sessions: ['7PM'], venue: null }),
    });
    renderForm();

    fireEvent.change(screen.getByLabelText(/^date$/i), { target: { value: '2099-04-03' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer Night' } });
    fireEvent.change(screen.getByLabelText(/session times/i), { target: { value: '7PM, 9:00 pm' } });
    fireEvent.change(screen.getByLabelText(/venue/i), { target: { value: 'Main Auditorium' } });
    fireEvent.click(screen.getByRole('button', { name: /^suggest this event$/i }));

    // The live search adds its own status while it runs: read the confirmation's own region.
    const status = (await screen.findByText(/is already awaiting review/)).closest('[role="status"]');
    expect(status).toHaveTextContent(/"Prayer Night" is already awaiting review by MNL editors/);
    expect(status).toHaveTextContent(/session times and venue you just entered were not added/i);
    expect(status).not.toHaveTextContent(/suggestion sent/i);
  });

  it('shows the server error and keeps the button for a retry when a suggestion fails', async () => {
    searchEvents.mockResolvedValue({ success: true, matches: [rockMatch] });
    suggestEvent.mockResolvedValueOnce({ success: false, error: 'Event suggestions are unavailable right now.' });
    suggestEvent.mockResolvedValueOnce({ success: true, suggestion: suggestion({ title: 'Prayer Night' }) });
    renderForm();

    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer' } });
    fireEvent.click(await screen.findByRole('button', { name: /suggest this one: prayer night/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Event suggestions are unavailable right now.');
    fireEvent.click(screen.getByRole('button', { name: /suggest this one: prayer night/i }));
    await waitFor(() => expect(suggestEvent).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('status')).toHaveTextContent(/editors will review/);
  });

  it('blocks submit until the times are valid and never calls the action for invalid input', () => {
    renderForm();
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer Night' } });
    const submit = screen.getByRole('button', { name: /^suggest this event$/i });
    expect(submit).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/session times/i), { target: { value: '7PM, later' } });
    expect(screen.getByText(/"later" is not a valid time/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/session times/i)).toHaveAttribute('aria-invalid', 'true');
    expect(submit).toBeDisabled();
    fireEvent.submit(screen.getByTestId('suggest-event-form'));
    expect(suggestEvent).not.toHaveBeenCalled();
  });

  it('opens an existing runsheet found while searching', async () => {
    searchEvents.mockResolvedValue({
      success: true,
      matches: [
        {
          ...rockMatch,
          key: 'runsheet:MNL:2099-04-03:prayer night',
          source: 'runsheet',
          sessions: [
            { time: '7PM', normalizedTime: '7PM', timeSignature: '19:00:00', hasRunsheet: true, channelId: 77, channelName: 'x' },
          ],
        },
      ],
    });
    const onOpenSession = renderForm();
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer' } });
    fireEvent.click(await screen.findByRole('button', { name: /open prayer night 7pm/i }));
    expect(onOpenSession).toHaveBeenCalledWith(77);
    expect(screen.queryByRole('button', { name: /suggest this one: /i })).not.toBeInTheDocument();
  });

  it('shows both the invalid-time and the too-many-sessions message when both apply', () => {
    renderForm();
    const times = ['later', ...Array.from({ length: 12 }, (_, i) => `${i + 1}AM`)].join(', ');
    fireEvent.change(screen.getByLabelText(/session times/i), { target: { value: times } });
    expect(screen.getByText(/"later" is not a valid time/i)).toBeInTheDocument();
    expect(screen.getByText(/at most 12 sessions/i)).toBeInTheDocument();
  });

  it('offers a campus choice only when more than one campus may be suggested for', () => {
    renderForm(jest.fn(), ['MNL', 'BNE']);
    expect(screen.getByLabelText(/^campus$/i)).toBeInTheDocument();
  });
});
