/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import type { EventSuggestion } from '@/lib/eventSuggestions';
import { NO_EVENT_PERMISSIONS, type EventPermissions } from '@/lib/eventPermissions';
import { listEventSuggestions, resolveEventSuggestion } from '@/server-actions/eventSuggestions';
import { rockCreateEventRunsheets } from '@/server-actions/rockCreateEventRunsheets';
import { rockSearchEvents } from '@/server-actions/rockSearchEvents';
import { PendingSuggestionsPanel, SpecialEventEntry } from '@/v3/events/EventEntries';

/**
 * The V3 entries as the app mounts them. A create or an accept navigates to the service, so its
 * outcome goes to the app-wide toaster (as on main); outcomes that stay on screen stay V3 notices.
 */
const mockPush = jest.fn();
const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, refresh: mockRefresh }) }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@/server-actions/rockSearchEvents', () => ({ rockSearchEvents: jest.fn() }));
jest.mock('@/server-actions/rockCreateEventRunsheets', () => ({ rockCreateEventRunsheets: jest.fn() }));
jest.mock('@/server-actions/eventSuggestions', () => ({
  suggestEvent: jest.fn(),
  listEventSuggestions: jest.fn(),
  resolveEventSuggestion: jest.fn(),
  countPendingEventSuggestions: jest.fn(),
}));

const mockSearch = jest.mocked(rockSearchEvents);
const mockCreate = jest.mocked(rockCreateEventRunsheets);
const mockList = jest.mocked(listEventSuggestions);
const mockResolve = jest.mocked(resolveEventSuggestion);

const editor: EventPermissions = {
  ...NO_EVENT_PERMISSIONS,
  reviewCampuses: ['MNL'],
  canCreateEvent: true,
  createScope: ['MNL'],
  homeCampus: 'MNL',
};

const pending: EventSuggestion = {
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
};

beforeEach(() => {
  jest.clearAllMocks();
  mockSearch.mockResolvedValue({ success: true, matches: [] });
});

async function fillSpecialEvent() {
  render(<SpecialEventEntry permissions={editor} />);
  fireEvent.click(screen.getByRole('button', { name: /^special event$/i }));
  fireEvent.change(screen.getByLabelText(/^date$/i), { target: { value: '2099-04-04' } });
  fireEvent.change(screen.getByLabelText(/event title/i), { target: { value: 'Prayer Night' } });
  await screen.findByTestId('event-match-empty');
}

describe('SpecialEventEntry', () => {
  it('raises the app-wide toast with the create summary as it opens the new service', async () => {
    mockCreate.mockResolvedValue({
      success: true,
      sessions: [{ time: '9AM', title: 'MNL Prayer Night // April 4, 2099 // 9AM', status: 'created', id: 931 }],
    });
    await fillSpecialEvent();

    fireEvent.click(screen.getByRole('button', { name: /create runsheet/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/services/931'));
    expect(toast.success).toHaveBeenCalledWith('Created "MNL Prayer Night // April 4, 2099 // 9AM"!');
  });

  it('keeps a failed create inside the open dialog as a V3 notice, with no toast', async () => {
    mockCreate.mockResolvedValue({ success: false, sessions: [], error: 'Rock rejected create.' });
    await fillSpecialEvent();

    fireEvent.click(screen.getByRole('button', { name: /create runsheet/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Rock rejected create.');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('PendingSuggestionsPanel', () => {
  it('raises the app-wide toast with the accept outcome as it opens the created service', async () => {
    mockList.mockResolvedValue({ success: true, suggestions: [pending] });
    mockResolve.mockResolvedValue({
      success: true,
      suggestion: { ...pending, status: 'accepted', createdRunsheetIds: [801] },
      sessions: [{ time: '9AM', title: 'MNL Good Friday // April 3, 2099 // 9AM', status: 'created', id: 801 }],
    });
    render(<PendingSuggestionsPanel permissions={editor} campus="MNL" />);

    fireEvent.click(await screen.findByRole('button', { name: /accept good friday/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/services/801'));
    expect(toast.success).toHaveBeenCalledWith('Created runsheets for "Good Friday".');
  });

  it('keeps a dismiss on screen as a V3 notice, with no toast', async () => {
    mockList.mockResolvedValue({ success: true, suggestions: [pending] });
    mockResolve.mockResolvedValue({ success: true, suggestion: { ...pending, status: 'dismissed' } });
    render(<PendingSuggestionsPanel permissions={editor} campus="MNL" />);

    fireEvent.click(await screen.findByRole('button', { name: /dismiss good friday/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Dismissed "Good Friday".');
    expect(toast.success).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });
});
