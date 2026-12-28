/**
 * @jest-environment jsdom
 */
/* Issue 543 part D: the Runsheet tab across a midnight. */
import '@testing-library/jest-dom';
import { render, renderHook, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import { servicePhase, serviceWindow } from '@/v3/live-edit/lifecycle';
import { useLiveService } from '@/v3/live-edit/useLiveService';
import { ConnectedWorkspace, type ConnectedWorkspaceProps } from '@/v3/workspace/ConnectedWorkspace';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { loadWorkspaceSongs } from '@/v3/workspace/loadSongs';
import { RunsheetTabContent } from '../RunsheetTabContent';
import { NoServiceToday, RunsheetTabError } from '../states';

jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels', () => ({ rockGetAvailableRunsheetChannels: jest.fn() }));
jest.mock('@/server-actions/v3/plan/getServicePlan', () => ({ getServicePlan: jest.fn() }));
jest.mock('@/v3/workspace/loadSongs', () => ({ loadWorkspaceSongs: jest.fn(async () => ({})) }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: jest.fn(), replace: jest.fn(), push: jest.fn() }), usePathname: () => '/runsheet' }));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/apply/styles', () => ({}));
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({ saveDraft: jest.fn() }));
jest.mock('@/v3/awareness', () => ({ PresenceAvatars: () => null, useServiceUpdates: () => ({ toast: null, others: [], editing: {} }) }));
jest.mock('@/v3/awareness/client', () => ({ awarenessClient: {} }));
jest.mock('@/v3/history', () => ({ VersionHistory: () => null }));
jest.mock('@/v3/history/client', () => ({ historyClient: {} }));

const USER = { contact: { id: 7, campusId: 1 } } as never;

/** Each service: its name and the stored prep start its plan is timed from. Every plan runs 2 h 46 min. */
function channels(...services: Array<{ id: number; name: string; start: number }>) {
  jest.mocked(loadWorkspaceSongs).mockResolvedValue({});
  jest.mocked(rockGetAvailableRunsheetChannels).mockResolvedValue({ success: true, channels: services.map(({ id, name }) => ({ id, name })) } as never);
  jest.mocked(getServicePlan).mockImplementation(async (channelId: number) => {
    const { name, start } = services.find(({ id }) => id === channelId)!;
    return { success: true, plan: fixturePlan({ canEdit: false, channelId, name, startMinutes: start }) };
  });
}

async function contentAt(iso: string) {
  jest.setSystemTime(new Date(iso));
  return (await RunsheetTabContent({ user: USER, searchParams: Promise.resolve({}) })) as ReactElement<ConnectedWorkspaceProps>;
}

/** What the tab opens at `iso`, with each picker row's phase as the workspace works it out, also `later`. */
async function tabAt(iso: string, later?: string) {
  const element = await contentAt(iso);
  if (element.type === NoServiceToday) return null;
  if (element.type === RunsheetTabError) return 'error';
  expect(element.type).toBe(ConnectedWorkspace);
  const { plan, schedule, services } = element.props;
  const clock = later ? readCampusClock(new Date(later), schedule.timeZone) : element.props.clock;
  const { result } = renderHook(() =>
    useLiveService({ serviceId: plan.channelId, canEdit: false, schedule, clock, frozenClock: true, window: serviceWindow(plan.activities, plan.serviceStartMinutes) }),
  );
  const picker = Object.fromEntries(
    services!.map((service) => [
      service.id,
      service.id === plan.channelId ? result.current.phase : servicePhase(schedule.dateKey, service.window, result.current.clock),
    ]),
  );
  return { opened: plan.channelId, picker };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

it('opens tomorrow’s service once its prep starts this evening', async () => {
  channels(
    { id: 1, name: 'MNL Vigil // January 1, 2027 // 12:30AM', start: 23 * 60 + 30 },
    { id: 2, name: 'MNL Dusk // December 31, 2026 // 6PM', start: 17 * 60 },
  );
  expect(await tabAt('2026-12-31T23:29:00+08:00')).toEqual({ opened: 2, picker: { 2: 'past' } });
  expect(await tabAt('2026-12-31T23:30:00+08:00')).toEqual({ opened: 1, picker: { 1: 'running', 2: 'past' } });
});

it('keeps yesterday’s service open until its planned end, with today’s still to come', async () => {
  channels(
    { id: 1, name: 'MNL Vigil // December 31, 2026 // 11PM', start: 22 * 60 },
    { id: 2, name: 'MNL Morning // January 1, 2027 // 10AM', start: 9 * 60 },
  );
  expect(await tabAt('2027-01-01T00:45:00+08:00')).toEqual({ opened: 1, picker: { 1: 'running', 2: 'upcoming' } });
  expect(await tabAt('2027-01-01T00:46:00+08:00')).toEqual({ opened: 2, picker: { 2: 'upcoming' } });
});

it('of two running across a midnight opens the one that started last', async () => {
  channels(
    { id: 1, name: 'MNL Vigil // December 31, 2026 // 11PM', start: 22 * 60 },
    { id: 2, name: 'MNL Dawn // January 1, 2027 // 12:30AM', start: 23 * 60 + 30 },
  );
  expect(await tabAt('2027-01-01T00:15:00+08:00')).toEqual({ opened: 2, picker: { 1: 'running', 2: 'running' } });
});

it('says there is no service today once yesterday’s has ended or cannot be read', async () => {
  channels({ id: 1, name: 'MNL Vigil // December 31, 2026 // 11PM', start: 22 * 60 });
  expect(await tabAt('2027-01-01T00:46:00+08:00')).toBeNull();
  jest.mocked(getServicePlan).mockResolvedValue({ success: false, error: 'Runsheet not found', notFound: true } as never);
  expect(await tabAt('2027-01-01T00:15:00+08:00')).toBeNull();
});

it('shows an error, not an empty day, when yesterday’s service cannot be read', async () => {
  channels({ id: 1, name: 'MNL Vigil // December 31, 2026 // 11PM', start: 22 * 60 });
  jest.mocked(getServicePlan).mockRejectedValue(new Error('Rock timed out'));
  expect(await tabAt('2027-01-01T00:15:00+08:00')).toBe('error');
});

it('keeps the picker right after a prep that ends before the event’s date begins', async () => {
  channels(
    { id: 1, name: 'MNL Vigil // January 1, 2027 // 12:30AM', start: 20 * 60 },
    { id: 2, name: 'MNL Dusk // December 31, 2026 // 6PM', start: 17 * 60 },
  );
  expect(await tabAt('2026-12-31T21:00:00+08:00', '2026-12-31T22:50:00+08:00')).toEqual({ opened: 1, picker: { 1: 'past', 2: 'past' } });
});

it.each([
  ['2026-12-31T23:45:00+08:00', 'MNL Vigil // January 1, 2027 // 12:30AM', 23 * 60 + 30, '11:45 PM Manila time.'],
  ['2027-01-01T00:15:00+08:00', 'MNL Vigil // December 31, 2026 // 11PM', 22 * 60, '12:15 AM Manila time.'],
])('draws the live mark in the workspace at %s', async (iso, name, start, line) => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  channels({ id: 1, name, start });
  render(await contentAt(iso));
  expect(screen.getByText(line, { exact: false })).toBeInTheDocument();
  expect(document.querySelector('.v3-ws-sub')).toHaveTextContent('Live');
});

it('reads a neighbouring day only when a midnight can reach it', async () => {
  channels(
    { id: 1, name: 'MNL Yesterday // December 31, 2026 // 11PM', start: 22 * 60 },
    { id: 2, name: 'MNL Tomorrow // January 2, 2027 // 10AM', start: 9 * 60 },
  );
  expect(await tabAt('2027-01-01T12:00:00+08:00')).toBeNull();
  expect(getServicePlan).not.toHaveBeenCalled();
});
