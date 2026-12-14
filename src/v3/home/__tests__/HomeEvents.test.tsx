/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { EventSuggestion } from '@/lib/eventSuggestions';
import { listEventSuggestions } from '@/server-actions/eventSuggestions';
import type { EventAccess } from '@/v3/events/access';
import { FIXTURE_TODAY, volunteerAssignments } from '@/v3/roster/fixtureData';
import { HomePageClient } from '../HomePageClient';

const push = jest.fn();
const refresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh }),
  usePathname: () => '/',
}));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn().mockResolvedValue({}) }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn(), rockPost: jest.fn() }));
jest.mock('@/server-actions/rockSearchEvents', () => ({
  rockSearchEvents: jest.fn().mockResolvedValue({ success: true, matches: [] }),
}));
jest.mock('@/server-actions/rockCreateEventRunsheets', () => ({ rockCreateEventRunsheets: jest.fn() }));
jest.mock('@/server-actions/eventSuggestions', () => ({
  suggestEvent: jest.fn(),
  listEventSuggestions: jest.fn(),
  resolveEventSuggestion: jest.fn(),
}));
jest.mock('@/server-actions/v3/roster/rosterActions', () => ({ respondToAssignment: jest.fn() }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));

/** View-only viewer of Manila: suggests, never creates or reviews. */
const VIEWER: EventAccess = { fullEditor: false, canEdit: false, viewScope: ['MNL'], editScope: [], homeCampus: 'MNL' };
/** Grow editor: may edit Grow runsheets but is not a full editor, so suggests like a viewer. */
const GROW: EventAccess = { fullEditor: false, canEdit: true, viewScope: ['MNL'], editScope: [], homeCampus: 'MNL' };
/** Full runsheet editor of Manila. */
const EDITOR: EventAccess = { fullEditor: true, canEdit: true, viewScope: ['MNL'], editScope: ['MNL'], homeCampus: 'MNL' };

const PENDING: EventSuggestion = {
  id: 'sug-1',
  campus: 'MNL',
  title: 'Prayer Night',
  date: '2026-12-18',
  sessions: ['7:00 PM'],
  venue: null,
  source: 'runsheet',
  sourceRef: null,
  status: 'pending',
  suggestedByPersonId: 7,
  resolvedByPersonId: null,
  createdRunsheetIds: [],
  createdAt: '2026-12-13T01:00:00Z',
  updatedAt: '2026-12-13T01:00:00Z',
  resolvedAt: null,
};
const list = jest.mocked(listEventSuggestions);

function renderHome(events: EventAccess | null, canPlan = false) {
  return render(
    <HomePageClient
      version="v1"
      today={FIXTURE_TODAY}
      campusName="Manila"
      canPlan={canPlan}
      roster={{ state: 'ready', assignments: volunteerAssignments() }}
      services={{ state: 'ready', items: [] }}
      changes={{ state: 'ready', items: [] }}
      online
      eventAccess={events}
    />,
  );
}

beforeEach(() => {
  list.mockReset().mockResolvedValue({ success: true, suggestions: [] });
});

describe('Home: #149 event entries', () => {
  it.each([
    ['view-only viewer', VIEWER],
    ['Grow editor', GROW],
  ])('%s sees Suggest an event, which opens the suggest form', (_label, access) => {
    renderHome(access);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest an event' }));
    const dialog = screen.getByRole('dialog', { name: 'Suggest an event' });
    expect(within(dialog).getByLabelText('Event title')).toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
  });

  it('editor gets a link to the pending suggestions on Services, with the count', async () => {
    list.mockResolvedValue({ success: true, suggestions: [PENDING, { ...PENDING, id: 'sug-2' }] });
    renderHome(EDITOR, true);
    const link = await screen.findByRole('link', { name: '2 suggested events to review' });
    expect(link).toHaveAttribute('href', '/services#event-suggestions');
    expect(list).toHaveBeenCalledWith({ campus: 'MNL' });
    expect(screen.queryByRole('button', { name: 'Suggest an event' })).toBeNull();
  });

  it('editor with nothing pending sees no link', async () => {
    renderHome(EDITOR, true);
    await screen.findByRole('heading', { name: 'Services you plan' });
    await Promise.resolve();
    expect(screen.queryByRole('link', { name: /suggested event/ })).toBeNull();
  });

  it('shows no event entries without event access (fixtures)', () => {
    renderHome(null);
    expect(screen.queryByRole('button', { name: 'Suggest an event' })).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });
});
