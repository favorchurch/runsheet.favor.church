/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AppShell } from '../AppShell';
import { useShellLiveNavScope } from '../ShellContext';
import { liveNavHref, type LiveNavScope } from '../liveNavigation';
import type { TodayService } from '@/v3/runsheet-tab/schedule';

let mockPath = '/services';
jest.mock('next/navigation', () => ({ usePathname: () => mockPath }));

const now = new Date('2026-12-20T02:00:00Z');
const manila: TodayService = {
  id: 10, name: 'MNL 2026-12-20 10:00 AM', title: 'Sunday', dateKey: '2026-12-20',
  timeZone: 'Asia/Manila', campusName: 'Manila', window: { start: 600, end: 660 },
};
const brisbane: TodayService = {
  ...manila, id: 20, name: 'BNE 2026-12-20 12:00 PM', timeZone: 'Australia/Brisbane', campusName: 'Brisbane',
  window: { start: 720, end: 780 },
};
const user = { name: 'Demo User', initials: 'DU', campus: 'Manila' };
function Scope(props: LiveNavScope) {
  useShellLiveNavScope(props.path, props.campus, props.serviceId);
  return <p>Current view</p>;
}

/** The regular destination for a service or the /runsheet path is Services. */
function expectPickerLinks() {
  const pickerLinks = screen.getAllByRole('link', { name: 'Services' });
  expect(pickerLinks).toHaveLength(2);
  for (const link of pickerLinks) expect(link).toHaveAttribute('href', '/services');
  return pickerLinks;
}

function links(name = 'Live Runsheet') {
  return screen.queryAllByRole('link', { name });
}

/** The 4th tab of a service the person opened: labelled Runsheet, not Live Runsheet. */
function selectedLinks() {
  return links('Runsheet');
}

function show(read: (campus: 'MNL' | 'BNE' | 'SEL') => Promise<TodayService[]>, children: ReactNode) {
  return <AppShell user={user} homeCampus="MNL" readLiveNav={read}>{children}</AppShell>;
}

beforeEach(() => {
  mockPath = '/services';
  jest.useFakeTimers();
  jest.setSystemTime(now);
});
afterEach(() => jest.useRealTimers());

it('includes a current-campus live service only during its exact scheduled window', () => {
  expect(liveNavHref('MNL', undefined, [brisbane, manila], now)).toBe('/services/10');
  expect(liveNavHref('MNL', undefined, [brisbane], now)).toBeNull();
  expect(liveNavHref('MNL', undefined, [manila], new Date('2026-12-20T01:59:00Z'))).toBeNull();
  expect(liveNavHref('MNL', undefined, [manila], new Date('2026-12-20T03:00:00Z'))).toBeNull();
});

it('shows a Runsheet 4th tab for an opened service, then removes it when the campus/route changes', async () => {
  const read = jest.fn().mockResolvedValue([manila]);
  mockPath = '/services/42';
  const view = render(show(read, <Scope path="/services/42" campus="MNL" serviceId={42} />));
  expect(links()).toHaveLength(0);
  expect(selectedLinks()).toHaveLength(2);
  for (const link of expectPickerLinks()) expect(link).not.toHaveAttribute('aria-current');
  for (const link of selectedLinks()) {
    expect(link).toHaveAttribute('href', '/services/42');
    expect(link).toHaveAttribute('aria-current', 'page');
  }
  mockPath = '/services';
  view.rerender(show(read, <Scope path="/services" campus="BNE" />));
  await act(async () => {});
  expect(read).toHaveBeenLastCalledWith('BNE');
  expect(links()).toHaveLength(0);
  expect(selectedLinks()).toHaveLength(0);
  expectPickerLinks();
  expect(screen.getByText('Current view')).toBeInTheDocument();
});

it('ignores a late response from the previous campus after switching', async () => {
  let resolveManila!: (services: TodayService[]) => void;
  const manilaRead = new Promise<TodayService[]>((resolve) => { resolveManila = resolve; });
  const read = jest.fn((campus: string) => campus === 'MNL' ? manilaRead : Promise.resolve([brisbane]));
  const view = render(show(read, <Scope path="/services" campus="MNL" />));
  view.rerender(show(read, <Scope path="/services" campus="BNE" />));
  await act(async () => { resolveManila([manila]); });
  expect(read).toHaveBeenLastCalledWith('BNE');
  expect(links()).toHaveLength(2);
  for (const link of links()) expect(link).toHaveAttribute('href', '/services/20');
});

it('marks Services, not the separate shortcut, while on the old /runsheet path', async () => {
  mockPath = '/runsheet';
  const read = jest.fn().mockResolvedValue([]);
  render(show(read, <Scope path="/runsheet" campus="MNL" serviceId={42} />));
  await act(async () => {});
  for (const link of expectPickerLinks()) expect(link).toHaveAttribute('aria-current', 'page');
  expect(selectedLinks()).toHaveLength(2);
  for (const link of selectedLinks()) expect(link).not.toHaveAttribute('aria-current');
});

it('refreshes an open shell after a duration edit shortens then extends the current service', async () => {
  jest.setSystemTime(new Date('2026-12-20T02:30:00Z'));
  const read = jest.fn()
    .mockResolvedValueOnce([manila])
    .mockResolvedValueOnce([{ ...manila, window: { start: 600, end: 625 } }])
    .mockResolvedValueOnce([{ ...manila, window: { start: 600, end: 650 } }]);
  render(show(read, <p>Current view</p>));
  await act(async () => {});
  expect(links()).toHaveLength(2);
  await act(async () => { jest.advanceTimersByTime(15_000); });
  expect(links()).toHaveLength(0);
  await act(async () => { jest.advanceTimersByTime(15_000); });
  expect(links()).toHaveLength(2);
  expect(read).toHaveBeenCalledTimes(3);
});

it('re-reads at the planned end rather than using stale end timing to hide the shortcut', async () => {
  jest.setSystemTime(new Date('2026-12-20T02:59:55Z'));
  const read = jest.fn()
    .mockResolvedValueOnce([manila])
    .mockResolvedValueOnce([{ ...manila, window: { start: 600, end: 670 } }]);
  render(show(read, <p>Current view</p>));
  await act(async () => {});
  await act(async () => { jest.advanceTimersByTime(5_000); });
  expect(read).toHaveBeenCalledTimes(2);
  expect(links()).toHaveLength(2);
});

it('clears automatic Live when going offline and ignores the old in-flight read', async () => {
  const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  let resolveRead!: (services: TodayService[]) => void;
  const pendingRead = new Promise<TodayService[]>((resolve) => { resolveRead = resolve; });
  const read = jest.fn().mockResolvedValueOnce([manila]).mockReturnValueOnce(pendingRead);
  try {
    const view = render(show(read, <Scope path="/services" campus="MNL" />));
    await act(async () => {});
    expect(links()).toHaveLength(2);
    await act(async () => { jest.advanceTimersByTime(15_000); });
    expect(read).toHaveBeenCalledTimes(2);
    online.mockReturnValue(false);
    await act(async () => { window.dispatchEvent(new Event('offline')); });
    expect(links()).toHaveLength(0);
    await act(async () => { resolveRead([manila]); });
    expect(links()).toHaveLength(0);

    mockPath = '/services/42';
    view.rerender(show(read, <Scope path="/services/42" campus="MNL" serviceId={42} />));
    expect(links()).toHaveLength(0);
    expect(selectedLinks()).toHaveLength(2);
    expect(selectedLinks()[0]).toHaveAttribute('href', '/services/42');
  } finally {
    online.mockRestore();
  }
});

it('hides an unverified shortcut and retries a transient error after 15 seconds', async () => {
  const read = jest.fn()
    .mockResolvedValueOnce([manila])
    .mockRejectedValueOnce(new Error('Could not verify live service windows.'))
    .mockResolvedValueOnce([manila]);
  render(show(read, <p>Current view</p>));
  await act(async () => {});
  expect(links()).toHaveLength(2);
  await act(async () => { jest.advanceTimersByTime(15_000); });
  expect(links()).toHaveLength(0);
  await act(async () => { jest.advanceTimersByTime(14_999); });
  expect(read).toHaveBeenCalledTimes(2);
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(read).toHaveBeenCalledTimes(3);
  expect(links()).toHaveLength(2);
});

it('uses the slower discovery cadence for a confirmed empty service day', async () => {
  const read = jest.fn().mockResolvedValue([]);
  render(show(read, <p>Current view</p>));
  await act(async () => {});
  await act(async () => { jest.advanceTimersByTime(119_999); });
  expect(read).toHaveBeenCalledTimes(1);
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(read).toHaveBeenCalledTimes(2);
  expect(links()).toHaveLength(0);
});

it('expires the verified window even if a refresh started before the end is still pending', async () => {
  jest.setSystemTime(new Date('2026-12-20T02:59:55Z'));
  const pending = new Promise<TodayService[]>(() => {});
  const read = jest.fn().mockResolvedValueOnce([manila]).mockReturnValueOnce(pending);
  render(show(read, <p>Current view</p>));
  await act(async () => {});
  expect(links()).toHaveLength(2);

  await act(async () => {
    jest.advanceTimersByTime(2_000);
    window.dispatchEvent(new Event('focus'));
  });
  expect(read).toHaveBeenCalledTimes(2);
  expect(links()).toHaveLength(2);
  await act(async () => { jest.advanceTimersByTime(3_000); });
  expect(read).toHaveBeenCalledTimes(2);
  expect(links()).toHaveLength(0);
});

it('expires an old live window immediately on visibility return without waiting for the refresh', async () => {
  jest.setSystemTime(new Date('2026-12-20T02:59:55Z'));
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const pending = new Promise<TodayService[]>(() => {});
  const read = jest.fn().mockResolvedValueOnce([manila]).mockReturnValueOnce(pending);
  try {
    render(show(read, <p>Current view</p>));
    await act(async () => {});
    expect(links()).toHaveLength(2);
    hidden.mockReturnValue(true);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    jest.setSystemTime(new Date('2026-12-20T03:00:10Z'));
    hidden.mockReturnValue(false);
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(read).toHaveBeenCalledTimes(2);
    expect(links()).toHaveLength(0);
  } finally {
    hidden.mockRestore();
  }
});
