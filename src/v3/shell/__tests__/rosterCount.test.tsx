/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import * as React from 'react';
import { AppShell } from '../AppShell';
import { RosterCountReport } from '../RosterCountReport';
import { useShell } from '../ShellContext';
import { passDevice } from '@/v3/offline/deviceTurn';
import { resetReadAccessForTests } from '../readAccess';
import { COUNT_MAX_AGE_MS, FIRST_READ_WAIT_MS, type RosterCountReports } from '../useRosterCount';

jest.mock('next/navigation', () => ({ usePathname: jest.fn(() => '/services') }));
jest.mock('../loadAgain', () => ({ loadAgain: jest.fn() }));
const mockPathname = jest.mocked(usePathname);
const USER = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea@example.test' };
const T0 = '2026-12-30T01:00:00.000Z';
const T1 = '2026-12-30T01:01:00.000Z';

let reports: RosterCountReports;
function Page() {
  reports = useShell()!.rosterCount!;
  return null;
}
const shell = (personId = 7, page: React.ReactNode = <Page />) => (
  <AppShell user={USER} confirmed={{ personId, campuses: [] }} liveRosterCount>
    {page}
  </AppShell>
);

const mockFetch = jest.fn();
const answer = (body: object | null, status = 200) => ({ ok: status === 200, status, json: async () => body, text: async () => '' });
const countReads = () => mockFetch.mock.calls.filter(([url]) => url === '/api/v3/me/roster-count').length;
const setAppBadge = jest.fn(async () => undefined);
const clearAppBadge = jest.fn(async () => undefined);
const online = jest.spyOn(window.navigator, 'onLine', 'get');
const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const badge = () => document.querySelector('.v3-count')?.textContent ?? null;

beforeEach(() => {
  resetReadAccessForTests();
  jest.useFakeTimers();
  mockPathname.mockReturnValue('/services');
  online.mockReturnValue(true);
  mockFetch.mockReset().mockResolvedValue(answer({ personId: 7, count: 3, readAt: T0 }));
  globalThis.fetch = mockFetch as never;
  Object.assign(window.navigator, { setAppBadge, clearAppBadge });
  setAppBadge.mockClear();
  clearAppBadge.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
  hidden.mockReturnValue(false);
});

it('asks once after the page is on screen, then not again on other pages until the number is old', async () => {
  const { rerender } = render(shell());
  expect(countReads()).toBe(0);
  await pass(FIRST_READ_WAIT_MS);
  expect(badge()).toBe('3');
  expect(screen.getAllByLabelText('3 need a response')).toHaveLength(2);
  mockPathname.mockReturnValue('/runsheet');
  rerender(shell());
  await pass(1000);
  act(() => void window.dispatchEvent(new Event('focus')));
  expect(countReads()).toBe(1);
  await pass(COUNT_MAX_AGE_MS);
  expect(countReads()).toBe(1);
  act(() => void window.dispatchEvent(new Event('focus')));
  expect(countReads()).toBe(2);
});

it.each(['/', '/roster'])('does not ask on %s, which brings the number itself', async (path) => {
  mockPathname.mockReturnValue(path);
  render(shell());
  await pass(COUNT_MAX_AGE_MS);
  act(() => void window.dispatchEvent(new Event('focus')));
  expect(countReads()).toBe(0);
  act(() => reports.report({ personId: 7, count: 2, readAt: T0 }));
  expect(badge()).toBe('2');
});

it('takes the number from Home, and asks when Home could not read the roster', async () => {
  mockPathname.mockReturnValue('/');
  const { unmount } = render(shell(7, <RosterCountReport personId={7} count={Promise.resolve(4)} readAt={T0} />));
  await pass(0);
  expect(badge()).toBe('4');
  expect(countReads()).toBe(0);
  unmount();
  render(shell(7, <RosterCountReport personId={7} count={Promise.resolve(null)} readAt={T0} />));
  await pass(0);
  expect(countReads()).toBe(1);
  expect(badge()).toBe('3');
});

it('drops with an answer, comes back when it fails, and ignores a page or read from before it', async () => {
  let late: (value: unknown) => void = () => undefined;
  mockFetch.mockReturnValue(new Promise((resolve) => (late = resolve)));
  render(shell());
  await pass(FIRST_READ_WAIT_MS);
  act(() => reports.report({ personId: 7, count: 3, readAt: T1 }));
  act(() => reports.report({ personId: 7, count: 2, readAt: T1 }, true));
  expect(badge()).toBe('2');
  late(answer({ personId: 7, count: 3, readAt: T1 }));
  await pass(0);
  act(() => reports.report({ personId: 7, count: 3, readAt: T0 }));
  expect(badge()).toBe('2');
  act(() => reports.report({ personId: 7, count: 3, readAt: T1 }, true));
  expect(badge()).toBe('3');
});

it.each(['hidden', 'offline'])('asks on the return when the page first opened %s', async (how) => {
  if (how === 'hidden') hidden.mockReturnValue(true);
  else online.mockReturnValue(false);
  render(shell());
  await pass(FIRST_READ_WAIT_MS);
  expect(countReads()).toBe(0);
  hidden.mockReturnValue(false);
  online.mockReturnValue(true);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('focus'));
  });
  await pass(0);
  expect(countReads()).toBe(1);
  expect(badge()).toBe('3');
});

it.each([
  ['newer', T1, '2'],
  ['older', T0, '3'],
])('next to a page read that lands first, a %s read of its own shows %s', async (_which, readAt, shown) => {
  let late: (value: unknown) => void = () => undefined;
  mockFetch.mockReturnValue(new Promise((resolve) => (late = resolve)));
  render(shell());
  act(() => reports.refresh());
  act(() => reports.report({ personId: 7, count: 3, readAt: '2026-12-30T01:00:30.000Z' }));
  expect(badge()).toBe('3');
  late(answer({ personId: 7, count: 2, readAt }));
  await pass(0);
  expect(badge()).toBe(shown);
});

it("never shows another person's number", async () => {
  mockFetch.mockResolvedValue(answer({ personId: 8, count: 5, readAt: T0 }));
  const { rerender } = render(shell());
  await pass(FIRST_READ_WAIT_MS);
  act(() => reports.report({ personId: 8, count: 5, readAt: T0 }));
  expect(badge()).toBeNull();
  act(() => reports.report({ personId: 7, count: 2, readAt: T0 }));
  expect(badge()).toBe('2');
  rerender(shell(8));
  expect(badge()).toBeNull();
});

it('keeps the last number offline and after a failed read, and hides it once signed out', async () => {
  render(shell());
  await pass(FIRST_READ_WAIT_MS);
  online.mockReturnValue(false);
  await pass(COUNT_MAX_AGE_MS);
  act(() => void window.dispatchEvent(new Event('focus')));
  expect(countReads()).toBe(1);
  expect(badge()).toBe('3');
  online.mockReturnValue(true);
  mockFetch.mockResolvedValue(answer(null, 502));
  act(() => void window.dispatchEvent(new Event('online')));
  await pass(0);
  expect(countReads()).toBe(2);
  expect(badge()).toBe('3');
  await pass(COUNT_MAX_AGE_MS);
  mockFetch.mockResolvedValue(answer(null, 401));
  clearAppBadge.mockClear();
  act(() => void window.dispatchEvent(new Event('focus')));
  await pass(0);
  expect(badge()).toBeNull();
  expect(clearAppBadge).toHaveBeenCalledTimes(1);
});

it('shows no number, and leaves the app icon alone, once another person has the device', async () => {
  render(shell());
  await pass(FIRST_READ_WAIT_MS);
  expect(badge()).toBe('3');
  clearAppBadge.mockClear();
  setAppBadge.mockClear();
  passDevice();
  act(() => void window.dispatchEvent(new Event('focus')));
  expect(badge()).toBeNull();
  await pass(COUNT_MAX_AGE_MS);
  act(() => void window.dispatchEvent(new Event('focus')));
  act(() => reports.report({ personId: 7, count: 4, readAt: T1 }));
  expect(badge()).toBeNull();
  // It may show the next person's number by now.
  expect(setAppBadge).not.toHaveBeenCalled();
  expect(clearAppBadge).not.toHaveBeenCalled();
  expect(countReads()).toBe(1);
});

it('puts the number on the installed app icon, and takes a number left there away first', async () => {
  render(shell());
  expect(clearAppBadge).toHaveBeenCalledTimes(1);
  await pass(FIRST_READ_WAIT_MS);
  expect(setAppBadge).toHaveBeenCalledWith(3);
  act(() => reports.report({ personId: 7, count: 0, readAt: T1 }));
  expect(clearAppBadge).toHaveBeenCalledTimes(2);
});

it('shows 99+ above 99 and still says the whole number', () => {
  render(<AppShell user={USER} rosterCount={120}>{null}</AppShell>);
  expect(badge()).toBe('99+');
  expect(screen.getAllByLabelText('120 need a response')).toHaveLength(2);
});
