/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, createEvent, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AppShell } from '../AppShell';
import { useShellLiveNavScope } from '../ShellContext';
import { runsheetNav, type LiveNavScope, type RunsheetNav } from '../liveNavigation';
import { useLiveNavigation } from '../useLiveNavigation';
import type { TodayService } from '@/v3/runsheet-tab/schedule';

let mockPath = '/services';
jest.mock('next/navigation', () => ({ usePathname: () => mockPath }));

const LIVE_NAME = 'Runsheet, service is live';
/** 10:00 AM in Manila: the first minute of the 10:00 to 11:00 window. */
const now = new Date('2026-12-20T02:00:00Z');
const manila: TodayService = {
  id: 10, name: 'MNL 2026-12-20 10:00 AM', title: 'Sunday', dateKey: '2026-12-20',
  timeZone: 'Asia/Manila', campusName: 'Manila', window: { start: 600, end: 660 },
};
const evening: TodayService = { ...manila, id: 11, name: 'MNL 2026-12-20 6:00 PM', window: { start: 1080, end: 1140 } };
const brisbane: TodayService = {
  ...manila, id: 20, name: 'BNE 2026-12-20 12:00 PM', timeZone: 'Australia/Brisbane', campusName: 'Brisbane',
  window: { start: 720, end: 780 },
};
const user = { name: 'Demo User', initials: 'DU', campus: 'Manila' };

function Scope(props: LiveNavScope) {
  useShellLiveNavScope(props.path, props.campus, props.serviceId);
  return <p>Current view</p>;
}

/** The selected service's scope, at its own path. */
function Open({ id, campus = 'MNL' }: { id: number; campus?: 'MNL' | 'BNE' }) {
  return <Scope path={'/services/' + id} campus={campus} serviceId={id} />;
}

function show(read: (campus: 'MNL' | 'BNE' | 'SEL') => Promise<TodayService[]>, children: ReactNode) {
  return <AppShell user={user} homeCampus="MNL" readLiveNav={read}>{children}</AppShell>;
}

function open(read: jest.Mock, id: number) {
  mockPath = '/services/' + id;
  return render(show(read, <Open id={id} />));
}

const navs = () => screen.getAllByRole('navigation', { name: 'Main' });

/** What each of the two navs (rail, then bar) shows for the fourth link. Throws on a mixed-up link. */
function runsheet(): ('none' | 'ordinary' | 'live')[] {
  return navs().map((nav) => {
    const link = within(nav).queryByRole('link', { name: /^Runsheet/ });
    if (!link) return 'none';
    const dot = link.querySelector('.v3-live-dot');
    const liveClass = link.classList.contains('v3-tab-live');
    if (link.getAttribute('aria-label') === LIVE_NAME && link.getAttribute('title') === LIVE_NAME && dot && liveClass) {
      expect(link).toHaveAccessibleName(LIVE_NAME);
      expect(link.querySelector('.v3-lbl')).toHaveTextContent(/^Runsheet$/);
      return 'live';
    }
    expect(link).toHaveAccessibleName('Runsheet');
    expect(link).not.toHaveAttribute('aria-label');
    expect(dot).toBeNull();
    expect(liveClass).toBe(false);
    return 'ordinary';
  });
}

/** Labels of the links in each nav, in order. */
const labels = () => navs().map((nav) => within(nav).getAllByRole('link').map((link) => link.textContent?.replace(/\d+$/, '')));

/** Exactly one aria-current per nav, on the link with this label. */
function expectCurrent(label: string) {
  for (const nav of navs()) {
    const current = within(nav).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent?.replace(/\d+$/, ''))).toEqual([label]);
  }
}

const settle = () => act(async () => {});

/** The rail's Runsheet link with no selected service (#280): the Runsheet tab, never live. */
function expectRailTabLink() {
  expect(within(navs()[0]).getByRole('link', { name: 'Runsheet' })).toHaveAttribute('href', '/runsheet');
}

/** The current link in the rail, then in the tab bar. */
function currentPerNav() {
  return navs().map((nav) =>
    within(nav).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page').map((link) => link.textContent?.replace(/\d+$/, '')),
  );
}
const advance = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

beforeEach(() => {
  mockPath = '/services';
  jest.useFakeTimers();
  jest.setSystemTime(now);
});
afterEach(() => jest.useRealTimers());

describe('runsheetNav', () => {
  it('is null without a selection, whatever is running', () => {
    expect(runsheetNav(undefined, [manila, brisbane], now)).toBeNull();
  });

  it('always links the selected service, and is live only while that exact service is inside its own window', () => {
    expect(runsheetNav(10, [manila], now)).toEqual({ href: '/services/10', live: true, liveIds: [10] });
    expect(runsheetNav(10, [manila], new Date('2026-12-20T01:59:00Z'))).toEqual({ href: '/services/10', live: false, liveIds: [] });
    expect(runsheetNav(10, [manila], new Date('2026-12-20T02:59:00Z'))).toEqual({ href: '/services/10', live: true, liveIds: [10] });
    expect(runsheetNav(10, [manila], new Date('2026-12-20T03:00:00Z'))).toEqual({ href: '/services/10', live: false, liveIds: [] });
  });

  it('is not live when another service is the one running, or when the selected one is not in the read', () => {
    expect(runsheetNav(11, [manila, evening], now)).toEqual({ href: '/services/11', live: false, liveIds: [] });
    expect(runsheetNav(12, [manila], now)).toEqual({ href: '/services/12', live: false, liveIds: [] });
    expect(runsheetNav(12, [], now)).toEqual({ href: '/services/12', live: false, liveIds: [] });
  });

  it('reads the window on the selected service\'s own campus clock', () => {
    // 02:30Z is 12:30 in Brisbane (window 12:00 to 13:00) and 10:30 in Manila: it is read on Brisbane's clock.
    const at = new Date('2026-12-20T02:30:00Z');
    expect(runsheetNav(20, [brisbane], at)?.live).toBe(true);
    expect(runsheetNav(20, [brisbane], new Date('2026-12-20T01:30:00Z'))?.live).toBe(false);
  });
});

describe('the open service\'s own Runsheet link', () => {
  it('does nothing on a plain tap, so the address keeps its query; another service\'s link still opens', async () => {
    const read = jest.fn().mockResolvedValue([manila]);
    jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    window.history.replaceState({}, '', '/services/10?from=home');
    open(read, 10);
    await settle();
    for (const nav of navs()) {
      const link = within(nav).getByRole('link', { name: LIVE_NAME });
      const event = createEvent.click(link, { button: 0 });
      fireEvent(link, event);
      expect(event.defaultPrevented).toBe(true);
      const newTab = createEvent.click(link, { button: 0, metaKey: true });
      fireEvent(link, newTab);
      expect(newTab.defaultPrevented).toBe(false);
    }
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    window.history.replaceState({}, '', '/services');
    const link = within(navs()[0]).getByRole('link', { name: LIVE_NAME });
    const away = createEvent.click(link, { button: 0 });
    fireEvent(link, away);
    expect(away.defaultPrevented).toBe(false);
    window.history.replaceState({}, '', '/');
    jest.mocked(window.scrollTo).mockRestore();
  });

  it('keeps the rail\'s Runsheet tab link on the tab page, with its query, on a plain tap', async () => {
    jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    mockPath = '/runsheet';
    window.history.replaceState({}, '', '/runsheet?autoService=7');
    render(show(jest.fn().mockResolvedValue([evening]), <Scope path="/runsheet" campus="MNL" />));
    await settle();
    const link = within(navs()[0]).getByRole('link', { name: /^Runsheet/ });
    const event = createEvent.click(link, { button: 0 });
    fireEvent(link, event);
    expect(event.defaultPrevented).toBe(true);
    window.history.replaceState({}, '', '/');
    jest.mocked(window.scrollTo).mockRestore();
  });
});

describe('nothing selected', () => {
  it('shows three destinations and no live cue while nothing is running', async () => {
    const read = jest.fn().mockResolvedValue([evening]);
    render(show(read, <Scope path="/services" campus="MNL" />));
    await settle();
    expect(read).toHaveBeenCalledWith('MNL');
    expect(runsheet()).toEqual(['ordinary', 'none']);
    expect(labels()).toEqual([['Home', 'Roster', 'Services', 'Runsheet'], ['Home', 'Roster', 'Services']]);
    expect(document.querySelector('.v3-live-dot')).toBeNull();
    expect(document.querySelector('[data-runsheet-tab]')).toBeNull();
    expectRailTabLink();
    expectCurrent('Services');
  });

  it.each([
    ['Services', '/services', <Scope key="s" path="/services" campus="MNL" />],
    ['Roster, which sets no scope', '/roster', <p key="r">Current view</p>],
  ])('shows the live tab on %s while a service is running, without making it current (#356)', async (_name, path, page) => {
    mockPath = path;
    render(show(jest.fn().mockResolvedValue([manila]), page));
    await settle();
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    for (const nav of navs()) expect(within(nav).getByRole('link', { name: LIVE_NAME })).toHaveAttribute('href', '/services/10');
    expect(document.querySelector('[data-runsheet-tab]')).toBeInTheDocument();
    expect(currentPerNav()[1]).toEqual([path === '/roster' ? 'Roster' : 'Services']);
  });

  it('keeps the live tab through a route change instead of hiding it for a round trip (#356)', async () => {
    const read = jest.fn().mockResolvedValue([manila]);
    mockPath = '/services';
    const view = render(show(read, <Scope path="/services" campus="MNL" />));
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    mockPath = '/roster';
    view.rerender(show(read, <p>Current view</p>));
    // Before anything settles: no gap in which the tab is gone.
    expect(runsheet()).toEqual(['live', 'live']);
    await settle();
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
  });

  it('keeps the live tab from a selected service to a page with none, before anything settles (#356)', async () => {
    const read = jest.fn().mockResolvedValue([manila]);
    const view = open(read, 10);
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    mockPath = '/roster';
    view.rerender(show(read, <p>Current view</p>));
    expect(runsheet()).toEqual(['live', 'live']);
    await settle();
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    expectCurrent('Roster');
  });

  it('marks the live tab current on the /runsheet page, in the bar too (#356)', async () => {
    mockPath = '/runsheet';
    render(show(jest.fn().mockResolvedValue([manila]), <Scope path="/runsheet" campus="MNL" />));
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    expectCurrent('Runsheet');
  });

  it('shows three destinations on a page that never set a scope while nothing runs, reading the home campus', async () => {
    const read = jest.fn().mockResolvedValue([evening]);
    render(show(read, <p>Current view</p>));
    await settle();
    expect(read).toHaveBeenCalledWith('MNL');
    expect(runsheet()).toEqual(['ordinary', 'none']);
  });
});

describe('the Songs page', () => {
  it('keeps the live Runsheet tab on a page with no tab current', async () => {
    jest.setSystemTime(now);
    mockPath = '/songs';
    render(show(jest.fn().mockResolvedValue([manila]), <p>Songs</p>));
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    for (const nav of navs()) expect(within(nav).getByRole('link', { name: LIVE_NAME })).toBeInTheDocument();
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(0);
  });
});

describe('a selected service', () => {
  it.each([
    ['upcoming', '2026-12-20T01:59:00Z'],
    ['ended', '2026-12-20T03:00:00Z'],
  ])('shows the ordinary Runsheet tab for an %s service, current, with no dot or live name', async (_phase, at) => {
    jest.setSystemTime(new Date(at));
    const read = jest.fn().mockResolvedValue([manila]);
    open(read, 10);
    await settle();
    expect(read).toHaveBeenCalledWith('MNL');
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    expect(labels()).toEqual([['Home', 'Roster', 'Services', 'Runsheet'], ['Home', 'Roster', 'Services', 'Runsheet']]);
    for (const nav of navs()) expect(within(nav).getByRole('link', { name: 'Runsheet' })).toHaveAttribute('href', '/services/10');
    expect(document.querySelector('[data-runsheet-tab]')).toBeInTheDocument();
    expectCurrent('Runsheet');
  });

  it('shows the live name, play tile and dot on both navs while that service is running', async () => {
    const read = jest.fn().mockResolvedValue([manila]);
    open(read, 10);
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    for (const nav of navs()) expect(within(nav).getByRole('link', { name: LIVE_NAME })).toHaveAttribute('href', '/services/10');
    expect(screen.queryByRole('link', { name: 'Live Runsheet' })).toBeNull();
    expectCurrent('Runsheet');
    // The live tab carries its own tile, so the sliding mark is hidden; the ordinary tab keeps it.
    expect(document.querySelectorAll('.v3-mark[data-none]')).toHaveLength(2);
  });

  it('keeps the sliding mark on the ordinary Runsheet tab', async () => {
    jest.setSystemTime(new Date('2026-12-20T01:59:00Z'));
    open(jest.fn().mockResolvedValue([manila]), 10);
    await settle();
    const marks = document.querySelectorAll<HTMLElement>('.v3-mark');
    expect(marks).toHaveLength(2);
    for (const mark of marks) {
      expect(mark).not.toHaveAttribute('data-none');
      expect(mark.style.getPropertyValue('--i')).toBe('3');
    }
  });

  it('is not live because it is selected: another service running on the campus changes nothing', async () => {
    const read = jest.fn().mockResolvedValue([manila, evening]);
    open(read, 11);
    await settle();
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    for (const nav of navs()) expect(within(nav).getByRole('link', { name: 'Runsheet' })).toHaveAttribute('href', '/services/11');
  });

  it('shows the ordinary tab for a selection when the shell has no reader, and never reads', async () => {
    mockPath = '/services/10';
    render(<AppShell user={user}><Open id={10} /></AppShell>);
    await settle();
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    expectCurrent('Runsheet');
  });

  it('keeps the ordinary tab when the selected service is not in the read at all', async () => {
    open(jest.fn().mockResolvedValue([]), 10);
    await settle();
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
  });

  it('goes before, during and after: ordinary, live at the start, ordinary again at the end', async () => {
    jest.setSystemTime(new Date('2026-12-20T01:59:30Z'));
    const read = jest.fn().mockResolvedValue([manila]);
    open(read, 10);
    await settle();
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    await advance(29_000);
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    await advance(1_000);
    expect(runsheet()).toEqual(['live', 'live']);
    expectCurrent('Runsheet');
    // One hour on, in steps so each refresh resolves, the planned end passes.
    for (let elapsed = 0; elapsed < 3_540_000; elapsed += 15_000) await advance(15_000);
    expect(runsheet()).toEqual(['live', 'live']);
    await advance(59_000);
    expect(runsheet()).toEqual(['live', 'live']);
    await advance(1_000);
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    expectCurrent('Runsheet');
  });

  it('removes the link as soon as the person leaves the service', async () => {
    const read = jest.fn().mockResolvedValue([manila]);
    const view = open(read, 10);
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    mockPath = '/services';
    view.rerender(show(read, <Scope path="/services" campus="MNL" />));
    await settle();
    // The service is still running, so the live tab stays, but it is no longer the current page.
    expect(runsheet()).toEqual(['live', 'live']);
    expectCurrent('Services');
    jest.setSystemTime(new Date('2026-12-20T03:00:00Z'));
    await advance(120_000);
    expect(runsheet()).toEqual(['ordinary', 'none']);
    expectCurrent('Services');
  });

  it('removes the link when the scope no longer matches the path, even before the page clears it', async () => {
    const read = jest.fn().mockResolvedValue([manila]);
    const view = open(read, 10);
    await settle();
    mockPath = '/roster';
    view.rerender(show(read, <Open id={10} />));
    // The campus read still says service 10 is running, so the live tab stays, on Roster.
    expect(runsheet()).toEqual(['live', 'live']);
    expectCurrent('Roster');
  });

  it('marks the Runsheet tab current for a service selected on the old /runsheet path', async () => {
    mockPath = '/runsheet';
    render(show(jest.fn().mockResolvedValue([manila]), <Scope path="/runsheet" campus="MNL" serviceId={10} />));
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    for (const nav of navs()) expect(within(nav).getByRole('link', { name: LIVE_NAME })).toHaveAttribute('href', '/services/10');
    expectCurrent('Runsheet');
    expect(document.querySelectorAll('.v3-mark[data-none]')).toHaveLength(2);
  });

  it('on the /runsheet tab with no selection, marks the rail\'s Runsheet link and keeps Services in the tab bar', async () => {
    mockPath = '/runsheet';
    render(show(jest.fn().mockResolvedValue([evening]), <Scope path="/runsheet" campus="MNL" />));
    await settle();
    expect(runsheet()).toEqual(['ordinary', 'none']);
    expectRailTabLink();
    expect(currentPerNav()).toEqual([['Runsheet'], ['Services']]);
  });

  it('does not show a live state for a previous service when the selection changes', async () => {
    let resolveFirst!: (services: TodayService[]) => void;
    const first = new Promise<TodayService[]>((resolve) => { resolveFirst = resolve; });
    const read = jest.fn().mockReturnValueOnce(first).mockResolvedValue([manila, evening]);
    const view = open(read, 10);
    mockPath = '/services/11';
    view.rerender(show(read, <Open id={11} />));
    await settle();
    // The one-tick fallback read (last campus) comes between the two selections' own reads.
    expect(read).toHaveBeenCalledTimes(3);
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    // The first read lands late and says service 10 is running: it must not touch service 11.
    await act(async () => { resolveFirst([manila]); });
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    for (const nav of navs()) expect(within(nav).getByRole('link', { name: 'Runsheet' })).toHaveAttribute('href', '/services/11');
  });

  it('is not live for the next service while the last one was, until its own read says so', async () => {
    const read = jest.fn().mockResolvedValueOnce([manila]).mockReturnValueOnce(new Promise<TodayService[]>(() => {}));
    const view = open(read, 10);
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    mockPath = '/services/11';
    view.rerender(show(read, <Open id={11} />));
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    await settle();
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
  });

  it('ignores a late response from the previous campus after switching', async () => {
    let resolveManila!: (services: TodayService[]) => void;
    const manilaRead = new Promise<TodayService[]>((resolve) => { resolveManila = resolve; });
    const read = jest.fn((campus: string) => campus === 'MNL' ? manilaRead : Promise.resolve([brisbane]));
    mockPath = '/services/20';
    const view = render(show(read, <Open id={20} campus="MNL" />));
    view.rerender(show(read, <Open id={20} campus="BNE" />));
    await act(async () => { resolveManila([{ ...manila, id: 20 }]); });
    expect(read).toHaveBeenLastCalledWith('BNE');
    // 10:00 Manila is 12:00 in Brisbane: the Brisbane read says running, the late Manila read is dropped.
    expect(runsheet()).toEqual(['live', 'live']);
  });
});

describe('useLiveNavigation renders', () => {
  it('never renders live for a newly selected service from a read made for the previous selection', async () => {
    // 10:30Z is 18:30 in Manila: the evening service (11) is running, the morning one (10) has ended.
    jest.setSystemTime(new Date('2026-12-20T10:30:00Z'));
    const read = jest.fn().mockResolvedValue([manila, evening]);
    const seen: (RunsheetNav | null)[] = [];
    const { rerender } = renderHook(
      ({ id }: { id: number }) => {
        const { nav } = useLiveNavigation(read, 'MNL', id, '/services/' + id);
        seen.push(nav);
        return nav;
      },
      { initialProps: { id: 10 } },
    );
    await settle();
    expect(seen.at(-1)).toEqual({ href: '/services/10', live: false, liveIds: [] });
    seen.length = 0;
    rerender({ id: 11 });
    // The read is the campus's whole list, so it answers service 11 at once, from the window it holds
    // for 11 itself (running now), never from service 10's.
    expect(seen.length).toBeGreaterThan(0);
    for (const nav of seen) expect(nav).toEqual({ href: '/services/11', live: true, liveIds: [11] });
    await settle();
    expect(seen.at(-1)).toEqual({ href: '/services/11', live: true, liveIds: [11] });
  });
});

describe('refresh, offline and failure rules', () => {
  it('refreshes after a duration edit shortens then extends the running service', async () => {
    jest.setSystemTime(new Date('2026-12-20T02:30:00Z'));
    const read = jest.fn()
      .mockResolvedValueOnce([manila])
      .mockResolvedValueOnce([{ ...manila, window: { start: 600, end: 625 } }])
      .mockResolvedValueOnce([{ ...manila, window: { start: 600, end: 650 } }]);
    open(read, 10);
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    await advance(15_000);
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    await advance(15_000);
    expect(runsheet()).toEqual(['live', 'live']);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('re-reads at the planned end rather than using stale end timing to drop the live state', async () => {
    jest.setSystemTime(new Date('2026-12-20T02:59:55Z'));
    const read = jest.fn()
      .mockResolvedValueOnce([manila])
      .mockResolvedValueOnce([{ ...manila, window: { start: 600, end: 670 } }]);
    open(read, 10);
    await settle();
    await advance(5_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(runsheet()).toEqual(['live', 'live']);
  });

  it('clears live when going offline and ignores the old in-flight read', async () => {
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    let resolveRead!: (services: TodayService[]) => void;
    const pendingRead = new Promise<TodayService[]>((resolve) => { resolveRead = resolve; });
    const read = jest.fn().mockResolvedValueOnce([manila]).mockReturnValueOnce(pendingRead);
    try {
      open(read, 10);
      await settle();
      expect(runsheet()).toEqual(['live', 'live']);
      await advance(15_000);
      expect(read).toHaveBeenCalledTimes(2);
      online.mockReturnValue(false);
      await act(async () => { window.dispatchEvent(new Event('offline')); });
      expect(runsheet()).toEqual(['ordinary', 'ordinary']);
      await act(async () => { resolveRead([manila]); });
      expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    } finally {
      online.mockRestore();
    }
  });

  it('drops live on an unverified read and retries a transient error after 15 seconds', async () => {
    const read = jest.fn()
      .mockResolvedValueOnce([manila])
      .mockRejectedValueOnce(new Error('Could not verify live service windows.'))
      .mockResolvedValueOnce([manila]);
    open(read, 10);
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    await advance(15_000);
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    await advance(14_999);
    expect(read).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(read).toHaveBeenCalledTimes(3);
    expect(runsheet()).toEqual(['live', 'live']);
  });

  it('never goes live from a failed first read', async () => {
    const read = jest.fn().mockRejectedValue(new Error('Could not verify live service windows.'));
    open(read, 10);
    await settle();
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
  });

  it('uses the slower discovery cadence for a confirmed empty service day', async () => {
    const read = jest.fn().mockResolvedValue([]);
    open(read, 10);
    await settle();
    await advance(119_999);
    expect(read).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(read).toHaveBeenCalledTimes(2);
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
  });

  it('expires the verified window even if a refresh started before the end is still pending', async () => {
    jest.setSystemTime(new Date('2026-12-20T02:59:55Z'));
    const pending = new Promise<TodayService[]>(() => {});
    const read = jest.fn().mockResolvedValueOnce([manila]).mockReturnValueOnce(pending);
    open(read, 10);
    await settle();
    expect(runsheet()).toEqual(['live', 'live']);
    await act(async () => {
      jest.advanceTimersByTime(2_000);
      window.dispatchEvent(new Event('focus'));
    });
    expect(read).toHaveBeenCalledTimes(2);
    expect(runsheet()).toEqual(['live', 'live']);
    await advance(3_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(runsheet()).toEqual(['ordinary', 'ordinary']);
  });

  it('expires an old live window immediately on visibility return without waiting for the refresh', async () => {
    jest.setSystemTime(new Date('2026-12-20T02:59:55Z'));
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const pending = new Promise<TodayService[]>(() => {});
    const read = jest.fn().mockResolvedValueOnce([manila]).mockReturnValueOnce(pending);
    try {
      open(read, 10);
      await settle();
      expect(runsheet()).toEqual(['live', 'live']);
      hidden.mockReturnValue(true);
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      jest.setSystemTime(new Date('2026-12-20T03:00:10Z'));
      hidden.mockReturnValue(false);
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      expect(read).toHaveBeenCalledTimes(2);
      expect(runsheet()).toEqual(['ordinary', 'ordinary']);
    } finally {
      hidden.mockRestore();
    }
  });
});
