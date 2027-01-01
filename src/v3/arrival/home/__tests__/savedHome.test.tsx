/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useLayoutEffect, type ReactElement, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server.node';
import V3Layout from '@/app/(v3)/layout';
import HomeLoading from '@/app/(v3)/loading';
import HomePage from '@/app/(v3)/page';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import type { HomeDay } from '@/lib/v3/home/nextServiceDay';
import { loadHomeDay } from '@/v3/home/loadHomeDay';
import { HOME_RETURN_KEY } from '@/v3/home/HomeDayScreen';
import { markHistoryStep } from '@/v3/home/homeReturn';
import { loadHome, saveHome } from '@/v3/offline/savedCopies';
import { OfflineStore, createMemoryArea } from '@/v3/offline/store';
import { formatConfirmed } from '@/v3/offline/time';
import { loadRosterData } from '@/v3/roster/loadRoster';
import { newLoadForTests, resetReadAccessForTests } from '@/v3/shell/readAccess';
import { requireV3User, resolveV3Gate } from '@/v3/signin/gate';
import { WELCOME_KEY } from '@/v3/welcome/seen';
import { preload } from '../preload/preloads';
import type { AuthUser } from '@/types/AuthUser';

/*
 * Home as the app puts it together: the (v3) layout, its page and its loading state, with only the
 * gate, Rock's reads and the device store stood in for.
 */
let mockPath = '/';
/** The address the server was asked for, as the middleware passes it to the layout. */
let mockAsked = '/';
const mockRefresh = jest.fn();
let mockStore: OfflineStore;
jest.mock('next/navigation', () => ({
  usePathname: () => mockPath,
  useRouter: () => ({ prefetch: jest.fn(), refresh: mockRefresh }),
  redirect: jest.fn(),
  unstable_rethrow: jest.fn(),
}));
jest.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-runsheet-path': mockAsked }), cookies: async () => ({ get: () => undefined }) }));
jest.mock('@/v3/offline/store', () => ({
  ...jest.requireActual('@/v3/offline/store'),
  getOfflineStore: async () => mockStore,
}));
// What Home asks to have loaded ahead. How it is loaded and held: preload/__tests__/preloads.test.ts.
jest.mock('../preload/preloads');
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn(), resolveV3Gate: jest.fn() }));
jest.mock('@/v3/home/loadHomeDay', () => ({ loadHomeDay: jest.fn() }));
jest.mock('@/v3/roster/loadRoster', () => ({
  rosterFrame: () => ({ today: '2026-12-20', campus: 'MNL', campusName: 'Manila', loadedAt: '10:00 AM', version: new Date().toISOString() }),
  loadRosterData: jest.fn(async () => ({ state: 'ready', assignments: [] })),
}));
jest.mock('@/mcp/ownButton', () => ({ ownButtonOpen: async () => false }));
jest.mock('@/server-actions/v3/shell/connectedAssistants', () => ({ readConnectedAssistants: jest.fn(), endConnectedAssistant: jest.fn() }));
jest.mock('@/server-actions/v3/shell/readLiveNavigation', () => ({ readLiveNavigation: jest.fn(async () => []) }));
jest.mock('@/v3/recovery/UpdatePrompt', () => ({ UpdatePrompt: () => null }));
jest.mock('@/v3/shell/V3Root', () => ({ V3Root: ({ children }: { children: unknown }) => children }));
jest.mock('@/v3/home/home-day.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));

/** Sunday 20 December, 10:00 in Manila. The copy was read at 9:41. */
const NOW = new Date('2026-12-20T02:00:00.000Z');
const READ_AT = '2026-12-20T01:41:00.000Z';

const member = (id: number, campuses: string[] = ['MNL']) =>
  ({ contact: { id, fullName: 'Rina Torres', campusId: 1 }, rolesMap: {}, access: { runsheetCampuses: campuses } }) as unknown as AuthUser;
const RINA = member(4021);
const RINA_NARROWED = member(4021, []);
const BEA = member(5150);
const personOf = (user: AuthUser) => ({ personId: user.contact!.id, accessStamp: viewerStamp(user)! });

function ready(cue: string, date = '2026-12-20'): Extract<HomeDay, { state: 'ready' }> {
  return {
    state: 'ready',
    date,
    heading: 'Sunday, Dec 20',
    meta: ['Manila', '2 services'],
    cards: [5101, 5102].map((id, i) => ({
      id,
      heading: i ? '4PM' : '10AM',
      meta: 'Crowne · Sunday service',
      serving: null,
      rundown: { state: 'ready', cues: [{ id: id * 10, title: `${cue} ${id}`, time: null }] },
      href: `/services/${id}?from=home`,
    })),
  };
}
const FAILED: HomeDay = { state: 'error', campusName: 'Manila' };

const settle = () => act(async () => {
  for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
});

function deferred() {
  let resolve!: (day: HomeDay) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<HomeDay>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** The page as the server answers it for this session, with its day in hand or still on its way. */
async function page(day: HomeDay | Promise<HomeDay>, user: AuthUser = RINA): Promise<ReactElement> {
  jest.mocked(requireV3User).mockResolvedValue(user);
  if (day instanceof Promise) jest.mocked(loadHomeDay).mockReturnValue(day);
  else jest.mocked(loadHomeDay).mockResolvedValue(day);
  // The page must not wait for a slow day: fail at once if it does.
  let timer: ReturnType<typeof setTimeout>;
  const waited = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('the page waited for the day')), 1000);
  });
  return Promise.race([HomePage(), waited]).finally(() => {
    clearTimeout(timer);
    // The next read is a second later.
    jest.setSystemTime(Date.now() + 1000);
  });
}

/** Whose the layout is, and when it was read: with the page before it. A tap does not read it again. */
let layoutRead: { user: AuthUser; at: number } | null = null;

/** The layout of a load on which the gate let `user` in, around `children`. */
async function app(children: ReactNode, user: AuthUser = RINA): Promise<ReactElement> {
  jest.mocked(resolveV3Gate).mockResolvedValue({ state: 'allowed', user });
  const now = Date.now();
  if (layoutRead?.user !== user) layoutRead = { user, at: now - 1000 };
  jest.setSystemTime(layoutRead.at);
  const layout = (await V3Layout({ children })) as ReactElement;
  jest.setSystemTime(now);
  return layout;
}

async function open(children: ReactNode, user: AuthUser = RINA) {
  const view = render(await app(children, user));
  await settle();
  const show = async (next: ReactNode) => {
    view.rerender(await app(next, user));
    await settle();
  };
  return { ...view, show };
}

async function keep(user: AuthUser, day: HomeDay, readAt = READ_AT) {
  await mockStore.ensureIdentity(user.contact!.id);
  await saveHome(personOf(user), { day: day as never, campus: 'MNL', readAt }, mockStore);
}
const kept = (user: AuthUser) => loadHome(personOf(user), mockStore);

const skeleton = () => screen.queryByText('Loading home');
const spinners = () => document.querySelectorAll('.v3-spin').length;
const from = () => screen.queryByText(/^From /);
const notCurrent = () => screen.queryByText('This copy is not current.');
const cardLink = (time: string) => screen.getByRole('link', { name: new RegExp(`^${time} .*Open full runsheet$`) });
const bodies = () => Array.from(screen.getByRole('main').children);

beforeEach(() => {
  layoutRead = null;
  resetReadAccessForTests();
  jest.useFakeTimers({
    now: NOW,
    doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
  });
  mockPath = '/';
  mockAsked = '/';
  mockStore = new OfflineStore(createMemoryArea());
  jest.clearAllMocks();
  window.sessionStorage.clear();
  // Someone who has been here before: no one-time welcome takes the focus.
  window.localStorage.setItem(WELCOME_KEY, '1');
  window.scrollTo = jest.fn();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** The day with an event that has no runsheet yet as its second card (issue 625). */
function withAwaiting(cue: string): Extract<HomeDay, { state: 'ready' }> {
  const day = ready(cue);
  return { ...day, cards: [day.cards[0], { ...day.cards[1], rundown: { state: 'awaiting' }, href: null }] };
}

describe('the saved Home', () => {
  it('keeps a day with an event that has no runsheet yet, and shows it at once with nothing to open there', async () => {
    await keep(RINA, withAwaiting('Saved'));
    expect((await kept(RINA))?.day).toEqual(withAwaiting('Saved'));
    await open(<HomeLoading />);

    expect(skeleton()).not.toBeInTheDocument();
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();
    expect(screen.getByText('No runsheet yet')).toBeInTheDocument();
    expect(cardLink('10AM')).toHaveAttribute('href', '/services/5101?from=home');
    expect(screen.getAllByRole('link', { name: /Open full runsheet$/ })).toHaveLength(1);
    // The card with nothing to count still says it is being read.
    expect(document.querySelectorAll('.v3-hd-count .v3-spin')).toHaveLength(2);
  });

  it("shows an event with no runsheet yet only from that person's own copy", async () => {
    await keep(RINA, withAwaiting('Saved'));
    await open(<HomeLoading />, BEA);
    expect(skeleton()).toBeInTheDocument();
    expect(screen.queryByText('No runsheet yet')).not.toBeInTheDocument();
  });

  it('reads and shows nothing saved until the gate has confirmed the person', async () => {
    await keep(RINA, ready('Saved'));
    const read = jest.spyOn(mockStore, 'readAs');

    // The gate is held open: the session is there, Rock has not answered.
    jest.mocked(resolveV3Gate).mockImplementation(({ onSignedIn } = {}) => {
      onSignedIn?.();
      return new Promise(() => undefined);
    });
    const tree = (await V3Layout({ children: <HomeLoading /> })) as ReactElement<{ children: ReactElement<{ fallback: ReactNode }> }>;
    const held = render(<>{tree.props.children.props.fallback}</>);
    await settle();
    expect(screen.getByText('Signing in', { selector: '.v3-me-c' })).toBeInTheDocument();
    expect(held.container).not.toHaveTextContent('Saved 5101');
    expect(read).not.toHaveBeenCalled();
    held.unmount();

    await open(<HomeLoading />);
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();
    expect(skeleton()).not.toBeInTheDocument();
  });

  it('reads nothing for a session that names no Rock person', async () => {
    await keep(RINA, ready('Saved'));
    const read = jest.spyOn(mockStore, 'readAs');
    await open(<HomeLoading />, { rolesMap: {} } as unknown as AuthUser);
    expect(skeleton()).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
  });

  it('shows the copy with its time and a spinner there and at each cue count, with working links', async () => {
    await keep(RINA, ready('Saved'));
    await open(<HomeLoading />);
    expect(from()).toHaveTextContent(`From ${formatConfirmed(READ_AT)}`);
    expect(from()).not.toHaveTextContent('Dec');
    expect(from()!.querySelector('.v3-spin')).not.toBeNull();
    expect(document.querySelectorAll('.v3-hd-count .v3-spin')).toHaveLength(2);
    expect(spinners()).toBe(3);
    expect(cardLink('10AM')).toHaveAttribute('href', '/services/5101?from=home');
  });

  it('says the day of a copy that is not from today', async () => {
    const yesterday = '2026-12-19T01:41:00.000Z';
    await keep(RINA, ready('Saved'), yesterday);
    await open(<HomeLoading />);
    expect(from()).toHaveTextContent(`From ${formatConfirmed(yesterday)}`);
    expect(from()).toHaveTextContent('Dec');
  });

  it('drops a service day once the campus is past it, whatever the date is elsewhere', async () => {
    await keep(RINA, ready('Saved', '2026-12-19'));
    // 23:00 on the 19th in Manila.
    jest.setSystemTime(new Date('2026-12-19T15:00:00.000Z'));
    const before = await open(<HomeLoading />);
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();
    before.unmount();

    // 01:00 on the 20th in Manila, still the 19th in UTC.
    jest.setSystemTime(new Date('2026-12-19T17:00:00.000Z'));
    await open(<HomeLoading />);
    expect(skeleton()).toBeInTheDocument();
    expect(screen.queryByText('Saved 5101')).not.toBeInTheDocument();
  });

  it.each<[string, () => Promise<unknown>]>([
    ['nothing is saved', () => mockStore.ensureIdentity(RINA.contact!.id)],
    ['the copy was saved with other access', () => keep(RINA_NARROWED, ready('Saved'))],
  ])('shows the skeleton when %s', async (_name, given) => {
    await given();
    const view = await open(<HomeLoading />);
    expect(skeleton()).toBeInTheDocument();
    expect(view.container).not.toHaveTextContent('Saved 5101');
  });

  it('puts the fresh day into the same elements: focus and scroll stay, the marks go, nothing is replaced', async () => {
    await keep(RINA, ready('Saved'));
    const { show } = await open(<HomeLoading />);
    const link = cardLink('4PM');
    const before = bodies();
    link.focus();

    const read = deferred();
    await show(await page(read.promise));
    expect(cardLink('4PM')).toBe(link);
    expect(from()).toBeInTheDocument();

    await act(async () => read.resolve(ready('Fresh')));
    await settle();
    expect(screen.getByText('Fresh 5102')).toBeInTheDocument();
    expect(screen.queryByText('Saved 5102')).not.toBeInTheDocument();
    expect(cardLink('4PM')).toBe(link);
    expect(document.activeElement).toBe(link);
    expect(bodies()).toHaveLength(before.length);
    bodies().forEach((el, i) => expect(el).toBe(before[i]));
    expect(from()).not.toBeInTheDocument();
    expect(spinners()).toBe(0);
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('keeps the same elements when the fresh day comes with the page', async () => {
    await keep(RINA, ready('Saved'));
    const { show } = await open(<HomeLoading />);
    const link = cardLink('4PM');
    link.focus();
    await show(await page(ready('Fresh')));
    expect(screen.getByText('Fresh 5102')).toBeInTheDocument();
    expect(cardLink('4PM')).toBe(link);
    expect(document.activeElement).toBe(link);
    expect(from()).not.toBeInTheDocument();
  });

  it.each<[string, () => Promise<unknown>]>([
    ['showed the saved copy first', async () => keep(RINA, ready('Saved'))],
    ['came with the page', () => mockStore.ensureIdentity(RINA.contact!.id)],
  ])('keeps a fresh day on screen while it is read again, when it %s', async (_name, given) => {
    await given();
    const fromCopy = Boolean(await kept(RINA));
    const view = fromCopy ? await open(<HomeLoading />) : await open(await page(ready('Fresh')));
    if (fromCopy) await view.show(await page(ready('Fresh')));
    const link = cardLink('4PM');
    link.focus();

    const again = deferred();
    await view.show(await page(again.promise));
    expect(screen.getByText('Fresh 5102')).toBeInTheDocument();
    expect(cardLink('4PM')).toBe(link);
    expect(document.activeElement).toBe(link);
    expect(from()).not.toBeInTheDocument();
    expect(skeleton()).not.toBeInTheDocument();

    await act(async () => again.resolve(ready('Newest')));
    await settle();
    expect(screen.getByText('Newest 5102')).toBeInTheDocument();
    expect(document.activeElement).toBe(link);
  });

  it('keeps the return to the opened card', async () => {
    await keep(RINA, ready('Saved'));
    window.sessionStorage.setItem(HOME_RETURN_KEY, JSON.stringify({ id: 5102, y: 300 }));
    markHistoryStep();
    const read = deferred();
    await open(await page(read.promise));
    expect(window.scrollTo).toHaveBeenCalledWith(0, 300);
    expect(document.activeElement).toBe(cardLink('4PM'));
    await act(async () => read.resolve(ready('Fresh')));
    await settle();
    expect(screen.getByText('Fresh 5102')).toBeInTheDocument();
    expect(document.activeElement).toBe(cardLink('4PM'));
  });

  it.each<[string, (read: ReturnType<typeof deferred>) => void]>([
    ['answers with an error', (read) => read.resolve(FAILED)],
    ['throws', (read) => read.reject(new Error('down'))],
  ])('stays under a line saying it is not current when the fresh read %s, and loads again on a new read', async (_name, fail) => {
    await keep(RINA, ready('Saved'));
    const read = deferred();
    const { show } = await open(await page(read.promise));
    await act(async () => fail(read));
    await settle();
    expect(notCurrent()).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`The latest could not be loaded\\. It is from ${formatConfirmed(READ_AT)}\\.`))).toBeInTheDocument();
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();
    expect(spinners()).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    const again = deferred();
    await show(await page(again.promise));
    expect(notCurrent()).not.toBeInTheDocument();
    expect(spinners()).toBe(3);
    await act(async () => again.resolve(ready('Fresh')));
    await settle();
    expect(screen.getByText('Fresh 5101')).toBeInTheDocument();
    expect(spinners()).toBe(0);
  });

  it('keeps the copy under the not current line when the page’s read throws at once', async () => {
    await keep(RINA, ready('Saved'));
    jest.mocked(requireV3User).mockResolvedValue(RINA);
    jest.mocked(loadHomeDay).mockRejectedValue(new Error('down'));
    const { show } = await open(<HomeLoading />);
    await show(await HomePage());
    expect(notCurrent()).toBeInTheDocument();
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();
  });

  it('says it is not current while the device is offline, and does not leave the app to try again', async () => {
    await keep(RINA, ready('Saved'));
    jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    await open(await page(deferred().promise));
    expect(screen.getByText(new RegExp(`You are offline\\. It is from ${formatConfirmed(READ_AT)}\\.`))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`Offline\\. Showing what was last confirmed at ${formatConfirmed(READ_AT)}\\.`))).toBeInTheDocument();
    expect(spinners()).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('shows today’s error when the read fails and nothing is saved', async () => {
    await mockStore.ensureIdentity(RINA.contact!.id);
    const read = deferred();
    await open(await page(read.promise));
    expect(skeleton()).toBeInTheDocument();
    await act(async () => read.resolve(FAILED));
    await settle();
    expect(screen.getByText('Your next service day could not be loaded.')).toBeInTheDocument();
    expect(skeleton()).not.toBeInTheDocument();
  });

  it('has the shapes of the page below it while that page has no loading state yet (issue 644)', async () => {
    mockPath = '/services/5101';
    await open(<HomeLoading />);
    expect(screen.getByText('Loading the runsheet')).toBeInTheDocument();
    expect(screen.queryByText('Loading home')).not.toBeInTheDocument();
  });

  it('leaves no Home on another page, and comes back to the copy as it is now', async () => {
    await mockStore.ensureIdentity(RINA.contact!.id);
    const read = deferred();
    const { show } = await open(await page(read.promise));
    await act(async () => read.resolve(ready('Earlier')));
    await settle();
    expect(screen.getByText('Earlier 5101')).toBeInTheDocument();

    mockPath = '/roster';
    await show(<p>Roster page</p>);
    expect(screen.queryByText('Earlier 5101')).not.toBeInTheDocument();

    await keep(RINA, ready('Newer'), new Date(NOW.getTime() + 60_000).toISOString());
    mockPath = '/';
    await show(<HomeLoading />);
    expect(screen.getByText('Newer 5101')).toBeInTheDocument();
    expect(screen.queryByText('Earlier 5101')).not.toBeInTheDocument();
    expect(from()).toBeInTheDocument();

    // Left while the read is still on its way: nothing of Home follows.
    const slow = deferred();
    await show(await page(slow.promise));
    mockPath = '/roster';
    await show(<p>Roster page</p>);
    await act(async () => slow.resolve(ready('Late')));
    await settle();
    expect(screen.getByText('Roster page')).toBeInTheDocument();
    expect(screen.queryByText(/Late 5101|Newer 5101/)).not.toBeInTheDocument();
  });
});

describe('what Home keeps and renders', () => {
  it('keeps each fresh day, whether it came with the page or after it', async () => {
    await mockStore.ensureIdentity(RINA.contact!.id);
    const { show } = await open(await page(ready('First')));
    expect(await kept(RINA)).toMatchObject({ day: ready('First'), campus: 'MNL', readAt: NOW.toISOString() });

    const read = deferred();
    await show(await page(read.promise));
    await act(async () => read.resolve(ready('Second')));
    await settle();
    expect(await kept(RINA)).toMatchObject({ day: ready('Second') });
  });

  it('keeps a first day that is in before the device has become this person’s', async () => {
    const dana = member(9001);
    const claim = mockStore.ensureIdentity.bind(mockStore);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    jest.spyOn(mockStore, 'ensureIdentity').mockImplementation(async (id) => {
      await held;
      return claim(id);
    });
    await open(await page(ready('First'), dana), dana);
    expect(await kept(dana)).toBeNull();
    release();
    await settle();
    expect(await kept(dana)).toMatchObject({ day: ready('First') });
  });

  it('keeps the copy with the newer time when an older Home is shown', async () => {
    await mockStore.ensureIdentity(RINA.contact!.id);
    const { show } = await open(await page(ready('Earlier')));
    const restored = await page(ready('Earlier'));
    mockPath = '/roster';
    await show(<p>Roster page</p>);
    const newer = new Date(NOW.getTime() + 60_000).toISOString();
    await keep(RINA, ready('Newer'), newer);

    mockPath = '/';
    await show(restored);
    expect(screen.getByText('Earlier 5101')).toBeInTheDocument();
    expect(await kept(RINA)).toMatchObject({ day: ready('Newer'), readAt: newer });
  });

  it('does not keep a failed read', async () => {
    await keep(RINA, ready('Saved'));
    await open(await page(FAILED));
    expect(await kept(RINA)).toMatchObject({ day: ready('Saved') });
  });

  it('takes the copy away for the rest of the load once a read is made with other access, and keeps nothing', async () => {
    await keep(RINA, ready('Saved'));
    const { show, container } = await open(<HomeLoading />);
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();

    await show(await page(deferred().promise, RINA_NARROWED));
    expect(container).not.toHaveTextContent('Saved 5101');
    expect(skeleton()).toBeInTheDocument();

    mockPath = '/roster';
    await show(<p>Roster page</p>);
    mockPath = '/';
    await show(<HomeLoading />);
    expect(container).not.toHaveTextContent('Saved 5101');

    const read = deferred();
    await show(await page(read.promise, RINA_NARROWED));
    await act(async () => read.resolve(ready('Narrowed')));
    await settle();
    // Nothing is kept under either access, and what was saved under the old one is deleted, so nothing lists it.
    expect(await kept(RINA)).toBeNull();
    expect(await kept(RINA_NARROWED)).toBeNull();
    // Nor is a later read of this load, whatever access it was made with.
    await show(await page(ready('Again')));
    expect(await kept(RINA)).toBeNull();
  });

  it('does not take a refreshed load, page and access together, for changed access', async () => {
    await mockStore.ensureIdentity(RINA.contact!.id);
    const view = render(await app(await page(ready('First'))));
    await settle();
    // router.refresh(): the layout and the page arrive with the new access in one commit.
    view.rerender(await app(await page(ready('Narrowed'), RINA_NARROWED), RINA_NARROWED));
    await settle();
    expect(await kept(RINA_NARROWED)).toMatchObject({ day: ready('Narrowed') });
  });

  it('adds no read of its own to an open of Home', async () => {
    const fetched = jest.fn();
    global.fetch = fetched;
    await mockStore.ensureIdentity(RINA.contact!.id);
    await open(await page(ready('Fresh')));
    expect(await kept(RINA)).toMatchObject({ day: ready('Fresh') });
    expect(requireV3User).toHaveBeenCalledTimes(1);
    expect(resolveV3Gate).toHaveBeenCalledTimes(1);
    expect(loadHomeDay).toHaveBeenCalledTimes(1);
    expect(loadRosterData).toHaveBeenCalledTimes(1);
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(fetched).not.toHaveBeenCalled();
  });

  it('renders a day already in hand with the page, and the skeleton for one still on its way', async () => {
    expect(renderToString(await app(await page(ready('Fresh'))))).toContain('Fresh 5101');
    expect(renderToString(await app(await page(deferred().promise)))).toContain('Loading home');
  });
});

describe('the runsheets loaded ahead (issue 644)', () => {
  const loaded = () => jest.mocked(preload).mock.calls.map(([href, , stamp]) => [href, stamp]);

  it('are never asked for from a saved Home or one still on its way, only once the fresh day is in', async () => {
    await keep(RINA, ready('Saved'));
    const read = deferred();
    const { show } = await open(<HomeLoading />);
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();
    await show(await page(read.promise));
    expect(loaded()).toEqual([]);
    await act(async () => read.resolve(ready('Fresh')));
    await settle();
    expect(loaded()).toEqual([5101, 5102].map((id) => [`/services/${id}?from=home`, viewerStamp(RINA)]));
  });

  it('are those with a runsheet, also when the day came with the page', async () => {
    await open(await page(withAwaiting('Fresh')));
    expect(loaded()).toEqual([['/services/5101?from=home', viewerStamp(RINA)]]);
  });

  it('are asked for with a Grow role too, whose access check costs one more read each', async () => {
    const grow = { ...RINA, rolesMap: { growViewer: ['7:2026-12-20'] } } as unknown as AuthUser;
    await open(await page(ready('Fresh'), grow), grow);
    expect(screen.getByText('Fresh 5101')).toBeInTheDocument();
    expect(loaded()).toEqual([5101, 5102].map((id) => [`/services/${id}?from=home`, viewerStamp(grow)]));
  });

  it('are not asked for after a failed read, nor for a day read with other access', async () => {
    await open(await page(FAILED));
    await open(await page(ready('Narrowed'), RINA_NARROWED), RINA);
    expect(loaded()).toEqual([]);
  });
});

describe('an account switch in another tab (issue 595)', () => {
  const switchToBea = () => act(async () => {
    await keep(BEA, ready('Bea'));
  });

  // The page renders a day that came with it; the stage shows one that came after.
  it.each([
    ['came with the page', false],
    ['came after it', true],
  ])('checks the stamp of the day in every commit while a day with another stamp is read, when it %s', async (_name, later) => {
    await mockStore.ensureIdentity(RINA.contact!.id);
    /** What is in the document at each commit, before the browser may paint it. */
    const commits: string[] = [];
    const Watch = () => {
      useLayoutEffect(() => void commits.push(document.body.textContent ?? ''));
      return null;
    };
    const watched = async (home: ReactNode, user: AuthUser) => app(<>{home}<Watch /></>, user);

    const read = deferred();
    const view = render(await watched(await page(later ? read.promise : ready('Rina')), RINA));
    await act(async () => read.resolve(ready('Rina')));
    await settle();
    expect(screen.getByText('Rina 5101')).toBeInTheDocument();

    // A refresh with another stamp: layout and page come in one commit, and the day is slow.
    const slow = deferred();
    const next = await watched(await page(slow.promise, RINA_NARROWED), RINA_NARROWED);
    commits.length = 0;
    view.rerender(next);
    expect(view.container).not.toHaveTextContent('Rina 5101');
    await settle();
    expect(commits.length).toBeGreaterThan(0);
    expect(commits.filter((text) => text.includes('Rina 5101'))).toEqual([]);
    expect(view.container).not.toHaveTextContent('Rina 5101');
    expect(skeleton()).toBeInTheDocument();

    await act(async () => slow.resolve(ready('Narrowed')));
    await settle();
    expect(screen.getByText('Narrowed 5101')).toBeInTheDocument();
    expect(await kept(RINA_NARROWED)).toMatchObject({ day: ready('Narrowed') });
  });

  it('shows nobody\'s day any more once a refresh brings another person, until the app loads again', async () => {
    await mockStore.ensureIdentity(RINA.contact!.id);
    const view = render(await app(await page(ready('Rina'))));
    await settle();
    expect(screen.getByText('Rina 5101')).toBeInTheDocument();

    const next = await app(await page(ready('Bea'), BEA), BEA);
    const drawn: string[] = [];
    const watch = new MutationObserver(() => void drawn.push(document.body.textContent ?? ''));
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    view.rerender(next);
    expect(view.container).not.toHaveTextContent('Rina 5101');
    await settle();
    expect(view.container).not.toHaveTextContent(/Rina 5101|Bea 5101/);
    expect(skeleton()).toBeInTheDocument();
    watch.disconnect();
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.filter((text) => /Rina 5101|Bea 5101/.test(text))).toEqual([]);
    expect(await kept(BEA)).toBeNull();

    // As the full load it asks for.
    view.unmount();
    newLoadForTests();
    await open(await page(ready('Bea'), BEA), BEA);
    expect(screen.getByText('Bea 5101')).toBeInTheDocument();
  });

  it('takes the first person’s copy off the open tab, and off every view after', async () => {
    await keep(RINA, ready('Saved'));
    const view = await open(<HomeLoading />);
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();

    await switchToBea();
    fireEvent.focus(window);
    await settle();
    expect(view.container).not.toHaveTextContent(/Saved 5101|Bea 5101/);
    expect(skeleton()).toBeInTheDocument();

    view.unmount();
    const again = await open(<HomeLoading />);
    expect(again.container).not.toHaveTextContent(/Saved 5101|Bea 5101/);
  });

  it('reads the device again for a new read, and keeps nothing under the first person', async () => {
    await keep(RINA, ready('Saved'));
    const { show, container } = await open(<HomeLoading />);
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();

    await switchToBea();
    await show(await page(deferred().promise, RINA));
    expect(container).not.toHaveTextContent('Saved 5101');

    // The next read is made with the other session.
    await show(await page(ready('Bea new'), BEA));
    // It ends this document, which reads nothing on the device any more. As the load after it:
    expect(container).not.toHaveTextContent(/Saved 5101|Bea new 5101/);
    newLoadForTests();
    expect(await kept(BEA)).toMatchObject({ day: ready('Bea') });
    expect(await mockStore.currentPersonId()).toBe(BEA.contact!.id);
  });
});

describe('a remembered Home is checked against the newest read (issue 647)', () => {
  // Rina's own access changed, twice. A read for another person ends the document (tapFromHome.test.tsx).
  const BEA = member(4021, []);
  const CARA = member(4021, ['BNE']);
  /** What is in the document at each commit, before the browser may paint it. */
  let commits: string[];
  const Watch = () => {
    useLayoutEffect(() => void commits.push(document.body.textContent ?? ''));
    return null;
  };
  beforeEach(async () => {
    commits = [];
    await mockStore.ensureIdentity(RINA.contact!.id);
  });

  async function start(home: ReactNode) {
    const view = render(await app(<>{home}<Watch /></>));
    await settle();
    await answerSlow();
    const show = async (next: ReactNode, layout: AuthUser = RINA) => {
      view.rerender(await app(<>{next}<Watch /></>, layout));
      await settle();
      await answerSlow();
    };
    const leave = async () => {
      mockPath = '/roster';
      await show(<p>Roster page</p>);
      mockPath = '/';
      commits.length = 0;
    };
    return { show, leave };
  }
  const shownOf = (name: string) => commits.filter((text) => text.includes(`${name} 5101`));

  /** A Home whose day came with the page, or after it. The router's memory gives the same one back. */
  async function home(name: string, user: AuthUser, later: boolean) {
    if (!later) return page(ready(name), user);
    const read = deferred();
    slow.push(() => read.resolve(ready(name)));
    return page(read.promise, user);
  }
  const slow: Array<() => void> = [];
  const answerSlow = async () => {
    await act(async () => slow.splice(0).forEach((resolve) => resolve()));
    await settle();
  };

  it.each([
    ['came with the page', false],
    ['came after it', true],
  ])('refuses a day with another stamp, asks the server once, and shows its answer, when it %s', async (_name, later) => {
    const first = await home('Rina', RINA, later);
    const { show, leave } = await start(first);
    expect(screen.getByText('Rina 5101')).toBeInTheDocument();
    await show(await home('Bea', BEA, later));
    expect(screen.getByText('Bea 5101')).toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();

    await leave();
    await show(first);
    expect(commits.length).toBeGreaterThan(0);
    expect(shownOf('Rina')).toEqual([]);
    expect(skeleton()).toBeInTheDocument();
    await show(first);
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    await show(await home('Bea again', BEA, later), BEA);
    expect(screen.getByText('Bea again 5101')).toBeInTheDocument();
    expect(shownOf('Rina')).toEqual([]);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('shows a day again once the server confirms its stamp', async () => {
    const first = await home('Rina', RINA, false);
    const { show, leave } = await start(first);
    await show(await home('Bea', BEA, false));
    await leave();
    await show(first);
    expect(skeleton()).toBeInTheDocument();
    await show(await home('Rina now', RINA, false));
    expect(screen.getByText('Rina now 5101')).toBeInTheDocument();
    expect(skeleton()).not.toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('does not take a replaced stamp for the newest', async () => {
    const { show, leave } = await start(await home('Rina', RINA, false));
    const second = await home('Bea', BEA, false);
    await show(second);
    await show(await home('Cara', CARA, false));
    expect(screen.getByText('Cara 5101')).toBeInTheDocument();
    await leave();
    await show(second);
    expect(shownOf('Bea')).toEqual([]);
    expect(skeleton()).toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('waits for a connection before it asks', async () => {
    const first = await home('Rina', RINA, false);
    const { show, leave } = await start(first);
    await show(await home('Bea', BEA, false));
    await leave();
    const online = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    await show(first);
    expect(shownOf('Rina')).toEqual([]);
    expect(mockRefresh).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event('online')));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });
});

describe('the /offline shell the service worker keeps', () => {
  // Offline, the worker answers "/" with the HTML it fetched for /offline: nobody was asked about this load.
  it('shows no saved Home when it is opened at "/"', async () => {
    await keep(RINA, ready('Saved'));
    const read = jest.spyOn(mockStore, 'readAs');
    mockAsked = '/offline';
    const view = await open(<p>Runsheets kept on this device</p>);
    expect(view.container).not.toHaveTextContent('Saved 5101');
    expect(screen.getByText('Runsheets kept on this device')).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
    // What it was cached with stays: nothing was deleted on the strength of an old answer.
    expect(await kept(RINA)).toMatchObject({ day: ready('Saved') });
  });
});
