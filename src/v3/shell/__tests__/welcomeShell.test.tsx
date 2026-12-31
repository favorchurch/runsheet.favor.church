/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import V3Layout from '@/app/(v3)/layout';
import type { TodayService } from '@/v3/runsheet-tab/schedule';
import { AppShell } from '../AppShell';
import { resetReadAccessForTests } from '../readAccess';
import { useShellLiveNavScope } from '../ShellContext';
import { useLiveNavigation } from '../useLiveNavigation';

let mockPath = '/roster';
jest.mock('next/navigation', () => ({ usePathname: () => mockPath, redirect: jest.fn() }));
jest.mock('next/headers', () => ({
  headers: jest.fn(async () => new Headers()),
  cookies: jest.fn(async () => ({ get: () => undefined })),
}));
jest.mock('@/server-actions/v3/shell/readLiveNavigation', () => ({ readLiveNavigation: jest.fn(async () => []) }));
jest.mock('@/v3/signin/gate', () => ({
  resolveV3Gate: jest.fn(async () => ({ state: 'allowed', user: { sub: '1', email: 'mara@example.test', contact: { id: 1, fullName: 'Mara Santos', campusId: 1 } } })),
}));
jest.mock('@/v3/shell/V3Root', () => ({ V3Root: ({ children }: { children: ReactNode }) => <div className="v3">{children}</div> }));

/** 10:00 AM in Manila: inside the 10:00 to 11:00 window. */
const now = new Date('2026-12-20T02:00:00Z');
const running: TodayService = {
  id: 10, name: 'MNL 2026-12-20 10:00 AM', title: 'Sunday', dateKey: '2026-12-20',
  timeZone: 'Asia/Manila', campusName: 'Manila', window: { start: 600, end: 660 },
};
const later: TodayService = { ...running, id: 11, window: { start: 1080, end: 1140 } };
const user = { name: 'Demo User', initials: 'DU', campus: 'Manila' };

const dialog = () => screen.queryByRole('dialog', { name: 'Look and text size' });
const settle = () => act(async () => {});
const reader = (services: TodayService[]) => jest.fn(async () => services);

beforeEach(() => {
  // Each case is a page load of its own.
  resetReadAccessForTests();
  mockPath = '/roster';
  window.localStorage.clear();
  jest.useFakeTimers({ doNotFake: ['performance'] });
  jest.setSystemTime(now);
  jest.spyOn(performance, 'now').mockReturnValue(100);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function Page({ path, campus, discover }: { path: string; campus: 'MNL' | null; discover?: boolean }) {
  useShellLiveNavScope(path, campus, undefined, discover);
  return <p>page</p>;
}

function shell(read: () => Promise<TodayService[]>, { children = <p>page</p> as ReactNode, homeCampus = 'MNL' as 'MNL' | null, welcome = true } = {}) {
  return (
    <AppShell user={user} homeCampus={homeCampus} readLiveNav={read} welcome={welcome}>
      {children}
    </AppShell>
  );
}

describe('the welcome in the shell (issue 521)', () => {
  it('is asked for by the app layout', async () => {
    const root = (await V3Layout({ children: <p>page</p> })) as ReactElement<{ children: ReactElement }>;
    expect(isValidElement(root.props.children)).toBe(true);
    expect(root.props.children.type).toBe(AppShell);
    expect((root.props.children.props as { welcome?: boolean }).welcome).toBe(true);
  });

  it('is not there unless the shell is asked for it', async () => {
    render(shell(reader([]), { welcome: false }));
    await settle();
    expect(dialog()).not.toBeInTheDocument();
  });

  it('waits for the live read of the campus it watches, then opens when nothing is running', async () => {
    let answer: (services: TodayService[]) => void = () => undefined;
    const read = jest.fn(() => new Promise<TodayService[]>((resolve) => { answer = resolve; }));
    render(shell(read));
    await settle();
    expect(read).toHaveBeenCalledWith('MNL');
    expect(dialog()).not.toBeInTheDocument();
    await act(async () => answer([later]));
    expect(dialog()).toBeInTheDocument();
  });

  it('does not open while a service is running', async () => {
    render(shell(reader([running, later])));
    await settle();
    expect(dialog()).not.toBeInTheDocument();
  });

  it('does not open after a failed read, even when the retry answers', async () => {
    const read = jest.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue([]);
    render(shell(read));
    await settle();
    await act(async () => { jest.advanceTimersByTime(15_000); });
    expect(read).toHaveBeenCalledTimes(2);
    expect(dialog()).not.toBeInTheDocument();
  });

  it('opens with no campus to ask about', async () => {
    const read = reader([running]);
    render(shell(read, { homeCampus: null }));
    await settle();
    expect(read).not.toHaveBeenCalled();
    expect(dialog()).toBeInTheDocument();
  });

  it.each(['/', '/services'])('on %s waits for the page to name its campus', async (path) => {
    mockPath = path;
    const view = render(shell(reader([]), { homeCampus: null }));
    await settle();
    expect(dialog()).not.toBeInTheDocument();
    view.rerender(shell(reader([]), { homeCampus: null, children: <Page path={path} campus={null} discover={path === '/'} /> }));
    await settle();
    expect(dialog()).toBeInTheDocument();
  });

  it("does not open on Home when the page's campus, not the person's, has a running service", async () => {
    mockPath = '/';
    const read = reader([running]);
    render(shell(read, { homeCampus: null, children: <Page path="/" campus="MNL" discover /> }));
    await settle();
    expect(read).toHaveBeenCalledWith('MNL');
    expect(dialog()).not.toBeInTheDocument();
  });
});

describe('an answer read for an earlier page (issue 521, W2)', () => {
  /** Quiet on /roster, spoiled by a real key press so the welcome is still due, then /services with its read pending. */
  async function moveToServices() {
    let answer!: (services: TodayService[]) => void;
    let fail!: (error: Error) => void;
    const pending = new Promise<TodayService[]>((resolve, reject) => { answer = resolve; fail = reject; });
    const read = jest.fn<Promise<TodayService[]>, []>().mockResolvedValueOnce([]).mockReturnValueOnce(pending);
    const view = render(shell(read));
    fireEvent.keyDown(window, { key: 'Shift' });
    await settle();
    expect(dialog()).not.toBeInTheDocument();
    mockPath = '/services';
    view.rerender(shell(read, { children: <Page path="/services" campus="MNL" /> }));
    await settle();
    expect(read).toHaveBeenCalledTimes(2);
    expect(dialog()).not.toBeInTheDocument();
    return { answer: (services: TodayService[]) => act(async () => answer(services)), fail: () => act(async () => fail(new Error('down'))) };
  }

  it("does not open when the new page's read reports a running service", async () => {
    const next = await moveToServices();
    await next.answer([running]);
    expect(dialog()).not.toBeInTheDocument();
  });

  it("does not open when the new page's read fails", async () => {
    const next = await moveToServices();
    await next.fail();
    expect(dialog()).not.toBeInTheDocument();
  });

  it("opens when the new page's read says nothing is running", async () => {
    const next = await moveToServices();
    await next.answer([later]);
    expect(dialog()).toBeInTheDocument();
  });
});

describe('useLiveNavigation answers', () => {
  const pages = (read: () => Promise<TodayService[]>) => {
    const seen: ReturnType<typeof useLiveNavigation>[] = [];
    const hook = renderHook(
      ({ path, id }: { path: string; id?: number }) => {
        const result = useLiveNavigation(read, 'MNL', id, path, id === undefined);
        seen.push(result);
        return result;
      },
      { initialProps: { path: '/roster' } as { path: string; id?: number } },
    );
    return { ...hook, seen };
  };
  const once = (services: TodayService[]) =>
    jest.fn<Promise<TodayService[]>, []>().mockResolvedValueOnce(services).mockReturnValue(new Promise(() => undefined));

  it('is quiet only after a read for this arrival, on the first render, the next page and the way back', async () => {
    const read = once([later]);
    const hook = pages(read);
    await settle();
    expect(hook.result.current.answer).toBe('quiet');
    for (const path of ['/services', '/roster']) {
      hook.seen.length = 0;
      hook.rerender({ path });
      await settle();
      expect(hook.seen.length).toBeGreaterThan(0);
      expect(new Set(hook.seen.map((result) => result.answer))).toEqual(new Set(['unknown']));
    }
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("keeps the live tab, and says running at once, while the next page's read is pending", async () => {
    const read = once([running]);
    const hook = pages(read);
    await settle();
    const before = hook.result.current;
    expect(before.nav?.live).toBe(true);
    expect(before.answer).toBe('running');
    hook.seen.length = 0;
    hook.rerender({ path: '/services' });
    await settle();
    expect(hook.seen.length).toBeGreaterThan(0);
    for (const result of hook.seen) expect(result).toEqual(before);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('stays quiet while a later read on the same page is pending', async () => {
    const read = once([later]);
    const hook = pages(read);
    await settle();
    hook.seen.length = 0;
    // The service day refresh, then a selection made on the same page, which reads again.
    await act(async () => { jest.advanceTimersByTime(15_000); });
    expect(read).toHaveBeenCalledTimes(2);
    hook.rerender({ path: '/roster', id: 11 });
    await settle();
    expect(read).toHaveBeenCalledTimes(3);
    expect(new Set(hook.seen.map((result) => result.answer))).toEqual(new Set(['quiet']));
  });

  const answer = (read: (() => Promise<TodayService[]>) | undefined, campus: 'MNL' | null) =>
    renderHook(() => useLiveNavigation(read, campus, undefined, '/', true));

  it('tells nothing running apart from not read yet', async () => {
    const hook = answer(reader([later]), 'MNL');
    expect(hook.result.current).toEqual({ nav: null, answer: 'unknown' });
    await settle();
    expect(hook.result.current).toEqual({ nav: null, answer: 'quiet' });
  });

  it('says a running service and a failed read, and quiet with no campus', async () => {
    const live = answer(reader([running]), 'MNL');
    const broken = answer(async () => Promise.reject(new Error('down')), 'MNL');
    const none = answer(reader([running]), null);
    await settle();
    expect(live.result.current.answer).toBe('running');
    expect(broken.result.current.answer).toBe('failed');
    expect(none.result.current.answer).toBe('quiet');
  });

  it("does not carry one page's failure to the next arrival", async () => {
    const read = jest.fn().mockRejectedValueOnce(new Error('down')).mockReturnValue(new Promise(() => undefined));
    const seen: string[] = [];
    const hook = renderHook(
      ({ path }) => {
        const { answer } = useLiveNavigation(read, 'MNL', undefined, path, true);
        seen.push(answer);
        return answer;
      },
      { initialProps: { path: '/roster' } },
    );
    await settle();
    expect(hook.result.current).toBe('failed');
    seen.length = 0;
    hook.rerender({ path: '/services' });
    // Also on the first render at the new path, before any effect has run.
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain('failed');
  });
});
