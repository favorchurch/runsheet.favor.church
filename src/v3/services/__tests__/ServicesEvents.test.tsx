/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import type { EventSuggestion } from '@/lib/eventSuggestions';
import { listEventSuggestions } from '@/server-actions/eventSuggestions';
import type { EventAccess } from '@/v3/events/access';
import { ShellContext } from '@/v3/shell/ShellContext';
import { fixtureData, fixtureServiceActions, fixtureTemplateActions } from '../fixtures/data';
import { ServicesPageClient } from '../ServicesPageClient';
import type { ServicesPageData } from '../types';

const push = jest.fn();
const refresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh }),
  usePathname: () => '/',
  useSearchParams: () => searchParams,
}));
let searchParams = new URLSearchParams();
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

function renderScreen(events: EventAccess | null, data: Partial<ServicesPageData> = {}) {
  return render(
    <ServicesPageClient
      data={{ ...fixtureData(), ...data }}
      serviceActions={fixtureServiceActions()}
      templateActions={fixtureTemplateActions}
      now={new Date('2026-12-13T09:47:00+08:00')}
      eventAccess={events}
    />,
  );
}
const VIEWER_DATA: Partial<ServicesPageData> = { canPlan: false, planning: [], campuses: ['MNL'] };

beforeEach(() => {
  window.history.replaceState({}, '', '/services');
  HTMLElement.prototype.scrollIntoView = jest.fn();
  push.mockReset();
  list.mockReset().mockResolvedValue({ success: true, suggestions: [] });
});

it('refuses a list with another stamp than the newest read, and shows it with the same one (issue 647)', () => {
  const list = (revokedBy: string) => (
    <ShellContext.Provider value={{ user: { name: 'Rina Torres', initials: 'RT', campus: 'Manila' }, confirmed: { personId: 4021, campuses: ['MNL'], accessStamp: 'rina' }, revokedBy, newest: { stamp: revokedBy, readAt: '2026-12-13T01:47:00.000Z' }, openAccount: jest.fn() }}>
      <ServicesPageClient
        stamp="rina"
        readAt="2026-12-13T01:46:00.000Z"
        data={fixtureData()}
        serviceActions={fixtureServiceActions()}
        templateActions={fixtureTemplateActions}
        now={new Date('2026-12-13T09:47:00+08:00')}
        eventAccess={null}
      />
    </ShellContext.Provider>
  );
  const view = render(list('bea'));
  expect(document.querySelectorAll('.v3-svcs-grp')).toHaveLength(0);
  expect(refresh).toHaveBeenCalledTimes(1);
  view.rerender(list('rina'));
  expect(document.querySelectorAll('.v3-svcs-grp').length).toBeGreaterThan(0);
});

describe('Services: the filter and the router', () => {
  it('follows the address when the router drops the query while the screen stays mounted', () => {
    const page = () => (
      <ServicesPageClient
        data={fixtureData()}
        serviceActions={fixtureServiceActions()}
        templateActions={fixtureTemplateActions}
        now={new Date('2026-12-13T09:47:00+08:00')}
        eventAccess={null}
      />
    );
    const rows = () => document.querySelectorAll('.v3-svcs-grp .v3-row-t');
    searchParams = new URLSearchParams();
    const view = render(page());
    fireEvent.click(screen.getByRole('button', { name: 'Sunday' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter services' }), { target: { value: '11AM' } });
    searchParams = new URLSearchParams(window.location.search);
    view.rerender(page());
    expect(rows()).toHaveLength(2);

    // The Services link on the current page: a new address, no popstate, the same mounted screen.
    window.history.pushState({}, '', '/services');
    searchParams = new URLSearchParams();
    view.rerender(page());
    expect(screen.getByRole('searchbox', { name: 'Filter services' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Sunday' })).toHaveAttribute('aria-pressed', 'false');
    expect(rows()).toHaveLength(8);
  });
});

describe('Services: #149 event entries', () => {
  it.each([
    ['view-only viewer', VIEWER],
    ['Grow editor', GROW],
  ])('%s sees Suggest an event, which opens the suggest form, and no create or review', async (_label, access) => {
    renderScreen(access, VIEWER_DATA);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest an event' }));
    const dialog = screen.getByRole('dialog', { name: 'Suggest an event' });
    expect(within(dialog).getByLabelText('Event title')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Suggest this event/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Special event' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Pending event suggestions' })).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  it('editor sees Special event, which opens the event create form, and no Suggest', () => {
    renderScreen(EDITOR);
    expect(screen.getByRole('button', { name: 'New service' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Special event' }));
    const dialog = screen.getByRole('dialog', { name: 'Special event' });
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Special event' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Suggest an event' })).toBeNull();
  });

  it('editor sees the pending suggestions panel for the campus in view', async () => {
    list.mockResolvedValue({ success: true, suggestions: [PENDING] });
    renderScreen(EDITOR);
    const panel = await screen.findByRole('region', { name: 'Pending event suggestions' });
    expect(within(panel).getByText('Prayer Night')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Accept Prayer Night' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Dismiss Prayer Night' })).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith({ campus: 'MNL' });
  });

  it('scrolls after the arrival campus suggestions load, once even after switching campus', async () => {
    window.history.replaceState({}, '', '/services?campus=BNE#event-suggestions');
    list.mockImplementation(async ({ campus }) => ({ success: true, suggestions: [{ ...PENDING, campus }] }));
    renderScreen({ ...EDITOR, editScope: ['MNL', 'BNE'] }, { initialCampus: 'BNE' });
    await screen.findByRole('region', { name: 'Pending event suggestions' });
    await waitFor(() => expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledTimes(1));
    expect(list).toHaveBeenCalledWith({ campus: 'BNE' });
    fireEvent.click(screen.getByRole('button', { name: 'Campus: Brisbane' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Manila' }));
    await waitFor(() => expect(list).toHaveBeenCalledWith({ campus: 'MNL' }));
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('does not scroll without the hash', async () => {
    list.mockResolvedValue({ success: true, suggestions: [PENDING] });
    renderScreen(EDITOR);
    await screen.findByRole('region', { name: 'Pending event suggestions' });
    expect(HTMLElement.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it('a non-editor never gets Special event or the review panel, even with editing rights elsewhere', async () => {
    list.mockResolvedValue({ success: true, suggestions: [PENDING] });
    renderScreen(GROW);
    expect(screen.queryByRole('button', { name: 'Special event' })).toBeNull();
    await Promise.resolve();
    expect(screen.queryByRole('region', { name: 'Pending event suggestions' })).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  it('shows no event entries without event access (fixtures)', () => {
    renderScreen(null);
    expect(screen.queryByRole('button', { name: 'Special event' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Suggest an event' })).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });
});
