/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import RunsheetTabPage from '@/app/(v3)/runsheet/page';
import ServiceWorkspacePage from '@/app/(v3)/services/[channelId]/page';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { readPrepStart, savePrepStart, undoPrepStart } from '@/server-actions/v3/prep/prepStart';
import { requireV3User } from '@/v3/signin/gate';
import { keptPrepKey, loadPrep } from '@/v3/prep/kept';
import { withStart } from '@/v3/prep/model';
import { fixturePlan } from '../../fixtures/data';
import { loadWorkspaceSongs } from '../../loadSongs';

/* Issue 543, part D, on the real routes: the prep start and the date the Apply line names. */

jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/offline/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/v3/apply/ApplyLine', () => ({
  ...jest.requireActual('@/v3/apply/ApplyLine'),
  ApplyLine: ({ day }: { day: string }) => <p data-testid="apply-day">{day}</p>,
}));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/internal/channelAccess', () => ({
  PG_INT4_MAX: 2_147_483_647,
  isValidChannelId: (id: number) => Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647,
}));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({ saveDraft: jest.fn() }));
jest.mock('@/server-actions/v3/prep/prepStart', () => ({ readPrepStart: jest.fn(), savePrepStart: jest.fn(), undoPrepStart: jest.fn() }));
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels', () => ({ rockGetAvailableRunsheetChannels: jest.fn() }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/workspace/loadSongs', () => ({ loadWorkspaceSongs: jest.fn() }));
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => ({ toast: null, others: [], editing: {} }) }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));
const mockRefresh = jest.fn();
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: jest.fn(), refresh: mockRefresh, replace: mockReplace, push: jest.fn() }),
  usePathname: () => '/runsheet',
}));

const ID = 2291;
const settle = () => act(() => jest.advanceTimersByTimeAsync(500));

function at(now: string, name: string, start: number, canEdit = true) {
  jest.useFakeTimers({ now: new Date(now) });
  jest.mocked(rockGetAvailableRunsheetChannels).mockResolvedValue({ success: true, channels: [{ id: ID, name, time: '9AM' }] });
  jest.mocked(getServicePlan).mockResolvedValue({ success: true, plan: { ...withStart(fixturePlan({ canEdit }), start), channelId: ID, name } });
}

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  jest.mocked(requireV3User).mockResolvedValue({ contact: { id: 7, campusId: 1 } } as never);
  jest.mocked(loadWorkspaceSongs).mockResolvedValue({});
});
afterEach(() => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const servicePage = async () => ServiceWorkspacePage({ params: Promise.resolve({ channelId: String(ID) }) });
async function runsheetPage() {
  const page = await RunsheetTabPage({ searchParams: Promise.resolve({}) });
  const content = page.props.children;
  return content.type(content.props);
}
const pencil = () => document.querySelector<HTMLButtonElement>('.v3-prep-pencil');

describe('the Apply line names the service’s date by the campus’s own', () => {
  it.each([
    ['prep running on the evening before', '2026-12-31T15:45:00Z', 'MNL New Year Prayer // January 1, 2027 // 12:30AM', 23 * 60 + 30, 'on Jan 1'],
    ['the same service after midnight', '2026-12-31T16:45:00Z', 'MNL New Year Prayer // January 1, 2027 // 12:30AM', 23 * 60 + 30, 'today'],
    ['a service still running past midnight', '2026-12-31T16:15:00Z', 'MNL Watch Night // December 31, 2026 // 11PM', 22 * 60, 'on Dec 31'],
  ])('%s', async (_case, now, name, start, day) => {
    at(now, name, start);
    render(await servicePage());
    await settle();
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByTestId('apply-day')).toHaveTextContent(day);
  });
});

describe('the prep start', () => {
  const NAME = 'MNL Sunday Service // December 13, 2026 // 9AM';
  const EARLY = '2026-12-12T20:00:00Z';

  it.each([
    ['/services', servicePage],
    ['/runsheet', runsheetPage],
  ])('%s saves it, shows it at once in both views, keeps the typed time until then and undoes it', async (_route, page) => {
    at(EARLY, NAME, 480);
    jest.mocked(readPrepStart).mockResolvedValue({ status: 'ready', stored: null, startMinutes: 480, eventMinutes: 540, global: false });
    jest.mocked(savePrepStart).mockResolvedValue({ status: 'saved', stored: '7:30:00 AM', startMinutes: 450, previous: null, history: { recorded: true } });
    jest.mocked(undoPrepStart).mockResolvedValue({ status: 'saved', stored: null, startMinutes: 480, previous: '7:30:00 AM', history: { recorded: true } });
    render(await page());
    await settle();
    fireEvent.click(pencil()!);
    await settle();
    const sheet = screen.getByRole('dialog', { name: 'Prep start time' });
    fireEvent.change(within(sheet).getByLabelText('Prep starts'), { target: { value: '07:30' } });
    expect(loadPrep(keptPrepKey(7, ID))?.typed).toBe('07:30');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
    await settle();
    expect(savePrepStart).toHaveBeenCalledWith({ channelId: ID, baseValue: null, start: '07:30' });
    expect(loadPrep(keptPrepKey(7, ID))).toBeNull();
    expect(mockRefresh).toHaveBeenCalled();
    expect(document.querySelector('.v3-prep')).toBeNull();
    expect(document.querySelector('.v3-ws-list')).toHaveTextContent('7:30 AM');
    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    await settle();
    expect(document.querySelector('.v3-bk-grid .tc-act-time')).toHaveTextContent('7:30 AM');
    fireEvent.click(within(document.querySelector<HTMLElement>('.v3-toast')!).getByRole('button', { name: 'Undo' }));
    await settle();
    expect(undoPrepStart).toHaveBeenCalledWith({ channelId: ID, baseValue: '7:30:00 AM', restore: null });
    expect(document.querySelector('.v3-bk-grid .tc-act-time')).toHaveTextContent('8:00 AM');
  });

  it('holds the Runsheet tab on its day while a time is typed', async () => {
    at('2026-12-13T15:58:00Z', NAME, 480);
    jest.mocked(readPrepStart).mockResolvedValue({ status: 'ready', stored: null, startMinutes: 480, eventMinutes: 540, global: false });
    render(await runsheetPage());
    await settle();
    fireEvent.click(pencil()!);
    await settle();
    const sheet = screen.getByRole('dialog', { name: 'Prep start time' });
    fireEvent.change(within(sheet).getByLabelText('Prep starts'), { target: { value: '07:30' } });
    await act(() => jest.advanceTimersByTimeAsync(4 * 60_000));
    expect(mockReplace).not.toHaveBeenCalledWith('/runsheet', { scroll: false });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    await settle();
    expect(mockReplace).toHaveBeenCalledWith('/runsheet', { scroll: false });
  });

  it('shows no prep row and no pencil for a viewer', async () => {
    at(EARLY, NAME, 480, false);
    render(await servicePage());
    await settle();
    expect(document.querySelector('.v3-prep')).toBeNull();
    expect(pencil()).toBeNull();
    expect(document.querySelector('.v3-prep-b')).toBeNull();
  });
});
