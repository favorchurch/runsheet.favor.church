/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CreateEventForm } from '@/components/runsheet/CreateEventForm';
import { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import { rockCreateEventRunsheets } from '@/server-actions/rockCreateEventRunsheets';
import type { EventMatch } from '@/lib/runsheetEvents';

jest.mock('@auth0/nextjs-auth0', () => ({ getSession: jest.fn().mockResolvedValue(null) }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn().mockResolvedValue({}) }));
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPost: jest.fn() }));
jest.mock('@/server-actions/rockSearchEvents', () => ({
  rockSearchEvents: jest.fn(),
}));
jest.mock('@/server-actions/rockCreateEventRunsheets', () => ({
  rockCreateEventRunsheets: jest.fn(),
}));
jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
  success: jest.fn(),
  error: jest.fn(),
}));

const mockSearchEvents = jest.mocked(rockSearchEvents);
const mockCreateEventRunsheets = jest.mocked(rockCreateEventRunsheets);

const existingGoodFridayMatch: EventMatch = {
  key: 'runsheet:MNL:2026-04-03:good friday',
  source: 'runsheet',
  campus: 'MNL',
  date: '2026-04-03',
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
      channelName: 'MNL Good Friday // April 3, 2026 // 9AM',
    },
  ],
};

const rockScheduleMatch: EventMatch = {
  key: 'rock:MNL:2026-04-03:prayer night',
  source: 'rock',
  campus: 'MNL',
  date: '2026-04-03',
  title: 'MNL Prayer Night',
  normalizedTitle: 'prayer night',
  venue: 'Crowne Plaza',
  score: 0.9,
  titleScore: 0.9,
  dateScore: 1,
  dateDistanceDays: 0,
  sessions: [
    {
      time: '7PM',
      normalizedTime: '7PM',
      timeSignature: '19:00:00',
      hasRunsheet: false,
      scheduleId: 88,
    },
  ],
};

async function flushSearch() {
  await act(async () => {
    jest.advanceTimersByTime(300);
  });
}

describe('CreateEventForm', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockSearchEvents.mockResolvedValue({ success: true, matches: [] });
    mockCreateEventRunsheets.mockResolvedValue({
      success: true,
      sessions: [
        { time: '9AM', title: 'MNL Good Friday // April 3, 2026 // 9AM', status: 'created', id: 701 },
      ],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('limits campus choices to the editor edit scope, defaults to homeCampus, and fails closed when empty', () => {
    const first = render(<CreateEventForm runsheetCampuses={['BNE']} />);
    const singleSelect = screen.getByLabelText(/^campus$/i) as HTMLSelectElement;
    expect(Array.from(singleSelect.options).map((o) => o.value)).toEqual(['BNE']);
    expect(singleSelect.value).toBe('BNE');
    first.unmount();

    const second = render(<CreateEventForm runsheetCampuses={['ALL']} homeCampus="SEL" />);
    const allSelect = screen.getByLabelText(/^campus$/i) as HTMLSelectElement;
    expect(Array.from(allSelect.options).map((o) => o.value)).toEqual(['MNL', 'BNE', 'SEL']);
    expect(allSelect.value).toBe('SEL');
    second.unmount();

    render(<CreateEventForm runsheetCampuses={[]} />);
    expect(screen.getByText(/not authorized to create special events/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create runsheet/i })).toBeDisabled();
  });

  it('no matches: disables Create while search is pending, then enables Create when empty matches settle', async () => {
    const onCreated = jest.fn();
    render(<CreateEventForm runsheetCampuses={['MNL']} onCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText(/date/i), { target: { value: '2026-04-03' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Good Friday' } });

    // Create stays disabled while live duplicate search is debouncing / in-flight.
    expect(screen.getByRole('button', { name: /create runsheet/i })).toBeDisabled();

    await flushSearch();

    await waitFor(() =>
      expect(mockSearchEvents).toHaveBeenCalledWith({
        campus: 'MNL',
        query: 'Good Friday',
        date: '2026-04-03',
      }),
    );

    expect(await screen.findByTestId('event-match-empty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create runsheet/i })).toBeEnabled();
  });

  it('matches: shows existing runsheet and Rock schedule matches, opens existing session, and prefills via Use details', async () => {
    mockSearchEvents.mockResolvedValue({
      success: true,
      matches: [existingGoodFridayMatch, rockScheduleMatch],
    });
    const onOpenExisting = jest.fn();

    render(<CreateEventForm runsheetCampuses={['MNL']} onOpenExisting={onOpenExisting} />);

    fireEvent.change(screen.getByLabelText(/date/i), { target: { value: '2026-04-03' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer' } });

    await flushSearch();

    const openBtn = await screen.findByRole('button', { name: /open mnl good friday 9am/i });
    expect(screen.getByText('MNL Prayer Night')).toBeInTheDocument();
    expect(screen.getByText(/no runsheet/i)).toBeInTheDocument();

    fireEvent.click(openBtn);
    expect(onOpenExisting).toHaveBeenCalledWith(501);

    fireEvent.click(screen.getByRole('button', { name: /use details/i }));
    expect(screen.getByLabelText(/event title/i)).toHaveValue('MNL Prayer Night');
    expect(screen.getByLabelText(/venue/i)).toHaveValue('Crowne Plaza');
    expect(screen.getByLabelText(/session 1 time/i)).toHaveValue('7PM');
  });

  it('clears stale matches immediately when switching campus so cross-campus matches cannot be used', async () => {
    mockSearchEvents.mockResolvedValueOnce({
      success: true,
      matches: [rockScheduleMatch],
    });

    render(<CreateEventForm runsheetCampuses={['ALL']} homeCampus="MNL" />);

    fireEvent.change(screen.getByLabelText(/date/i), { target: { value: '2026-04-03' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer Night' } });

    await flushSearch();
    expect(await screen.findByText('MNL Prayer Night')).toBeInTheDocument();

    // Switch campus to BNE before the BNE search settles: MNL match must vanish immediately.
    fireEvent.change(screen.getByLabelText(/^campus$/i), { target: { value: 'BNE' } });
    expect(screen.queryByText('MNL Prayer Night')).not.toBeInTheDocument();
  });

  it('duplicate: disables Create while every session has an exact duplicate, opens inline, and re-enables on new session', async () => {
    mockSearchEvents.mockResolvedValue({
      success: true,
      matches: [existingGoodFridayMatch],
    });
    const onOpenExisting = jest.fn();

    render(<CreateEventForm runsheetCampuses={['MNL']} onOpenExisting={onOpenExisting} />);

    fireEvent.change(screen.getByLabelText(/date/i), { target: { value: '2026-04-03' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Good Friday' } });

    await flushSearch();

    expect(await screen.findByTestId('duplicate-event-notice')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create runsheet/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /exists · open/i }));
    expect(onOpenExisting).toHaveBeenCalledWith(501);

    // Adding a second non-duplicate session re-enables Create.
    fireEvent.click(screen.getByRole('button', { name: /add session/i }));
    fireEvent.change(screen.getByLabelText(/session 2 time/i), { target: { value: '11:30AM' } });

    expect(screen.queryByTestId('duplicate-event-notice')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create runsheet/i })).toBeEnabled();
  });

  it('submits multi-session event with venue and copyFromFirst and opens the first session on success', async () => {
    mockCreateEventRunsheets.mockResolvedValue({
      success: true,
      sessions: [
        {
          time: '9AM',
          title: 'MNL Easter Conference - Main Hall // April 4, 2026 // 9AM',
          status: 'created',
          id: 801,
        },
        {
          time: '2PM',
          title: 'MNL Easter Conference - Main Hall // April 4, 2026 // 2PM',
          status: 'created',
          id: 802,
        },
      ],
    });
    const onCreated = jest.fn();

    render(<CreateEventForm runsheetCampuses={['MNL']} onCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText(/date/i), { target: { value: '2026-04-04' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Easter Conference' } });
    fireEvent.change(screen.getByLabelText(/venue/i), { target: { value: 'Main Hall' } });

    await flushSearch();
    await waitFor(() => expect(screen.getByTestId('event-match-empty')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /add session/i }));
    fireEvent.change(screen.getByLabelText(/session 2 time/i), { target: { value: '2PM' } });
    fireEvent.click(screen.getByLabelText(/copy the first session's program/i));

    fireEvent.click(screen.getByRole('button', { name: /create 2 runsheets/i }));

    await waitFor(() =>
      expect(mockCreateEventRunsheets).toHaveBeenCalledWith({
        campus: 'MNL',
        title: 'Easter Conference',
        date: '2026-04-04',
        sessionTimes: ['9AM', '2PM'],
        venue: 'Main Hall',
        copyFromFirst: true,
      }),
    );

    expect(onCreated).toHaveBeenCalledWith(
      801,
      'MNL Easter Conference - Main Hall // April 4, 2026 // 9AM',
      undefined,
      undefined,
      [
        { id: 801, name: 'MNL Easter Conference - Main Hall // April 4, 2026 // 9AM' },
        { id: 802, name: 'MNL Easter Conference - Main Hall // April 4, 2026 // 2PM' },
      ],
    );
  });

  it('sends copyFromFirst: false for a single-session submit even when the checkbox is checked', async () => {
    render(<CreateEventForm runsheetCampuses={['MNL']} onCreated={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/date/i), { target: { value: '2026-04-04' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Worship Night' } });
    fireEvent.click(screen.getByLabelText(/copy the first session's program/i));

    await flushSearch();
    await waitFor(() => expect(screen.getByTestId('event-match-empty')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /create runsheet/i }));

    await waitFor(() =>
      expect(mockCreateEventRunsheets).toHaveBeenCalledWith({
        campus: 'MNL',
        title: 'Worship Night',
        date: '2026-04-04',
        sessionTimes: ['9AM'],
        venue: undefined,
        copyFromFirst: false,
      }),
    );
  });

  it('shows errors without calling onCreated when search or create actions fail', async () => {
    mockSearchEvents.mockResolvedValue({ success: false, matches: [], error: 'Rock search unavailable.' });
    mockCreateEventRunsheets.mockResolvedValueOnce({
      success: false,
      sessions: [],
      error: 'Rock rejected create.',
    });
    const onCreated = jest.fn();

    render(<CreateEventForm runsheetCampuses={['MNL']} onCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText(/date/i), { target: { value: '2026-04-04' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer Night' } });

    await flushSearch();
    expect(await screen.findByText('Rock search unavailable.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /create runsheet/i }));
    expect(await screen.findByText('Rock rejected create.')).toBeInTheDocument();
    expect(onCreated).not.toHaveBeenCalled();

    mockCreateEventRunsheets.mockRejectedValueOnce(new Error('Network timeout'));
    fireEvent.click(screen.getByRole('button', { name: /create runsheet/i }));
    expect(await screen.findByText('Network timeout')).toBeInTheDocument();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('does not invoke onCreated if the form unmounts before create resolves', async () => {
    let resolveCreate!: (val: Awaited<ReturnType<typeof rockCreateEventRunsheets>>) => void;
    mockCreateEventRunsheets.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const onCreated = jest.fn();

    const { unmount } = render(<CreateEventForm runsheetCampuses={['MNL']} onCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText(/date/i), { target: { value: '2026-04-04' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Night of Worship' } });

    await flushSearch();
    await waitFor(() => expect(screen.getByTestId('event-match-empty')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /create runsheet/i }));
    unmount();

    await act(async () => {
      resolveCreate({
        success: true,
        sessions: [{ time: '9AM', title: 'MNL Night of Worship // April 4, 2026 // 9AM', status: 'created', id: 999 }],
      });
    });

    expect(onCreated).not.toHaveBeenCalled();
  });

  it('rejects cross-campus markers in the title and invalid session times before submit', () => {
    render(<CreateEventForm runsheetCampuses={['MNL']} />);

    fireEvent.change(screen.getByLabelText(/date/i), { target: { value: '2026-04-04' } });
    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'BNE Youth Night' } });

    expect(screen.getByRole('alert')).toHaveTextContent(/another campus marker/i);
    expect(screen.getByRole('button', { name: /create runsheet/i })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Youth Night' } });
    fireEvent.change(screen.getByLabelText(/session 1 time/i), { target: { value: 'not-a-time' } });

    expect(screen.getByText(/enter a valid time/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create runsheet/i })).toBeDisabled();
  });
});
