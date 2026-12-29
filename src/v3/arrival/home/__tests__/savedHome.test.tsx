/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server.node';
import HomeLoading from '@/app/(v3)/loading';
import HomePage from '@/app/(v3)/page';
import { viewerStamp } from '@/lib/v3/offline/accessStamp';
import type { HomeDay } from '@/lib/v3/home/nextServiceDay';
import { ArrivalShell } from '@/v3/arrival/skeleton/ArrivalShell';
import { loadHomeDay } from '@/v3/home/loadHomeDay';
import { HOME_RETURN_KEY } from '@/v3/home/HomeDayScreen';
import { markHistoryStep } from '@/v3/home/homeReturn';
import { OfflineSupport } from '@/v3/offline/OfflineSupport';
import { loadHome, saveHome } from '@/v3/offline/savedCopies';
import { OfflineStore, createMemoryArea } from '@/v3/offline/store';
import { formatConfirmed } from '@/v3/offline/time';
import { loadRosterData } from '@/v3/roster/loadRoster';
import { AppShell } from '@/v3/shell/AppShell';
import type { ShellPerson } from '@/v3/shell/ShellContext';
import { requireV3User } from '@/v3/signin/gate';
import { HomeArrival } from '../HomeArrival';
import { HomeStage } from '../HomeStage';

let mockPath = '/';
const mockRefresh = jest.fn();
let mockStore: OfflineStore;
jest.mock('next/navigation', () => ({ usePathname: () => mockPath, useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock('@/v3/offline/store', () => ({
  ...jest.requireActual('@/v3/offline/store'),
  getOfflineStore: async () => mockStore,
}));
jest.mock('@/v3/signin/gate', () => ({ requireV3User: jest.fn() }));
jest.mock('@/v3/home/loadHomeDay', () => ({ loadHomeDay: jest.fn() }));
jest.mock('@/v3/roster/loadRoster', () => ({
  rosterFrame: () => ({ today: '2026-12-20', campus: 'MNL', campusName: 'Manila', loadedAt: '10:00 AM', version: '2026-12-20T02:00:00.000Z' }),
  loadRosterData: jest.fn(async () => ({ state: 'ready', assignments: [] })),
}));
jest.mock('@/v3/home/home-day.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));

/** Sunday 20 December, 10:00 in Manila. The copy was read at 9:41. */
const NOW = new Date('2026-12-20T02:00:00.000Z');
const READ_AT = '2026-12-20T01:41:00.000Z';

const RINA: ShellPerson = { personId: 4021, campuses: ['MNL'], accessStamp: 'rina-access' };
const BEA: ShellPerson = { personId: 5150, campuses: ['MNL'], accessStamp: 'bea-access' };
const USER = { name: 'Rina Torres', initials: 'RT', campus: 'Manila' };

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

const page = (day: HomeDay | Promise<HomeDay>, stamp = 'rina-access') => (
  <HomeArrival day={day} campus="MNL" loadedAt="10:00 AM" readAt={NOW.toISOString()} stamp={stamp} />
);

function app(children: ReactNode, { confirmed = RINA }: { confirmed?: ShellPerson | null } = {}) {
  return (
    <AppShell user={USER} confirmed={confirmed}>
      {confirmed ? <OfflineSupport personId={confirmed.personId} /> : null}
      <HomeStage>{children}</HomeStage>
    </AppShell>
  );
}

async function keep(person: ShellPerson, day: HomeDay, readAt = READ_AT) {
  await mockStore.ensureIdentity(person.personId);
  await saveHome({ personId: person.personId, accessStamp: person.accessStamp! }, { day: day as never, campus: 'MNL', readAt }, mockStore);
}
const kept = (person: ShellPerson) => loadHome({ personId: person.personId, accessStamp: person.accessStamp! }, mockStore);

const skeleton = () => screen.queryByText('Loading home');
const spinners = () => document.querySelectorAll('.v3-spin').length;
const from = () => screen.queryByText(/^From /);
const cardLink = (time: string) => screen.getByRole('link', { name: new RegExp(`^${time} .*Open full runsheet$`) });

beforeEach(() => {
  jest.useFakeTimers({
    now: NOW,
    doNotFake: ['nextTick', 'setImmediate', 'clearImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
  });
  mockPath = '/';
  mockStore = new OfflineStore(createMemoryArea());
  mockRefresh.mockReset();
  window.sessionStorage.clear();
  window.scrollTo = jest.fn();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the saved Home', () => {
  it('reads and shows nothing saved until the gate has confirmed the person', async () => {
    await keep(RINA, ready('Saved'));
    const read = jest.spyOn(mockStore, 'readAs');

    const held = render(<ArrivalShell path="/" />);
    await settle();
    expect(held.container).not.toHaveTextContent('Saved 5101');
    held.unmount();

    const view = render(app(<HomeLoading />, { confirmed: null }));
    await settle();
    expect(skeleton()).toBeInTheDocument();
    expect(view.container).not.toHaveTextContent('Saved 5101');
    expect(read).not.toHaveBeenCalled();

    view.rerender(app(<HomeLoading />));
    await settle();
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();
    expect(skeleton()).not.toBeInTheDocument();
  });

  it('shows the copy with its time and a spinner there and at each cue count, with working links', async () => {
    await keep(RINA, ready('Saved'));
    render(app(<HomeLoading />));
    await settle();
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
    render(app(<HomeLoading />));
    await settle();
    expect(from()).toHaveTextContent(`From ${formatConfirmed(yesterday)}`);
    expect(from()).toHaveTextContent('Dec');
  });

  it.each<[string, () => Promise<unknown>]>([
    ['nothing is saved', async () => mockStore.ensureIdentity(RINA.personId!)],
    ['the service day is before today', () => keep(RINA, ready('Saved', '2026-12-19'))],
    ['the copy was saved with other access', () => keep({ ...RINA, accessStamp: 'before' }, ready('Saved'))],
  ])('shows the skeleton when %s', async (_name, given) => {
    await given();
    const view = render(app(<HomeLoading />));
    await settle();
    expect(skeleton()).toBeInTheDocument();
    expect(view.container).not.toHaveTextContent('Saved 5101');
  });

  it('puts the fresh day into the same elements: focus and scroll stay, the marks go, nothing is replaced', async () => {
    await keep(RINA, ready('Saved'));
    const view = render(app(<HomeLoading />));
    await settle();
    const link = cardLink('4PM');
    const main = screen.getByRole('main');
    const bodies = () => Array.from(main.children);
    const before = bodies();
    link.focus();

    const read = deferred();
    view.rerender(app(page(read.promise)));
    await settle();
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

  it('keeps the return to the opened card', async () => {
    await keep(RINA, ready('Saved'));
    window.sessionStorage.setItem(HOME_RETURN_KEY, JSON.stringify({ id: 5102, y: 300 }));
    markHistoryStep();
    const read = deferred();
    render(app(page(read.promise)));
    await settle();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 300);
    expect(document.activeElement).toBe(cardLink('4PM'));
    await act(async () => read.resolve(ready('Fresh')));
    await settle();
    expect(document.activeElement).toBe(cardLink('4PM'));
  });

  it.each<[string, (read: ReturnType<typeof deferred>) => void]>([
    ['answers with an error', (read) => read.resolve({ state: 'error', campusName: 'Manila' })],
    ['is cut off', (read) => read.reject(new Error('network'))],
  ])('stays under a line saying it is not current when the fresh read %s', async (_name, fail) => {
    await keep(RINA, ready('Saved'));
    const read = deferred();
    const view = render(app(page(read.promise)));
    await settle();
    await act(async () => fail(read));
    await settle();
    expect(screen.getByText('This copy is not current.')).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`The latest could not be loaded\\. It is from ${formatConfirmed(READ_AT)}\\.`))).toBeInTheDocument();
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();
    expect(spinners()).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    view.rerender(app(page(Promise.resolve(ready('Fresh')))));
    await settle();
    expect(screen.queryByText('This copy is not current.')).not.toBeInTheDocument();
    expect(screen.getByText('Fresh 5101')).toBeInTheDocument();
  });

  it('says it is not current while the device is offline', async () => {
    await keep(RINA, ready('Saved'));
    jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    render(app(page(deferred().promise)));
    await settle();
    expect(screen.getByText(new RegExp(`You are offline\\. It is from ${formatConfirmed(READ_AT)}\\.`))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`Offline\\. Showing what was last confirmed at ${formatConfirmed(READ_AT)}\\.`))).toBeInTheDocument();
    expect(spinners()).toBe(0);
  });

  it('shows today’s error when the read fails and nothing is saved', async () => {
    await mockStore.ensureIdentity(RINA.personId!);
    const read = deferred();
    render(app(page(read.promise)));
    await settle();
    expect(skeleton()).toBeInTheDocument();
    await act(async () => read.resolve({ state: 'error', campusName: 'Manila' }));
    await settle();
    expect(screen.getByText('Your next service day could not be loaded.')).toBeInTheDocument();
    expect(skeleton()).not.toBeInTheDocument();
  });

  it('leaves no Home on another page, and reads the copy again on the way back', async () => {
    await keep(RINA, ready('Saved'));
    const view = render(app(<HomeLoading />));
    await settle();
    mockPath = '/roster';
    view.rerender(app(<p>Roster page</p>));
    await settle();
    expect(screen.queryByText('Saved 5101')).not.toBeInTheDocument();

    await keep(RINA, ready('Newer'));
    mockPath = '/';
    view.rerender(app(<HomeLoading />));
    expect(screen.queryByText('Saved 5101')).not.toBeInTheDocument();
    await settle();
    expect(screen.getByText('Newer 5101')).toBeInTheDocument();
  });
});

describe('what Home keeps and renders', () => {
  it('keeps each fresh day, whether it came with the page or after it', async () => {
    await mockStore.ensureIdentity(RINA.personId!);
    const view = render(app(page(ready('First'))));
    await settle();
    expect(await kept(RINA)).toMatchObject({ day: ready('First'), campus: 'MNL', readAt: NOW.toISOString() });

    view.rerender(app(page(Promise.resolve(ready('Second')))));
    await settle();
    expect(await kept(RINA)).toMatchObject({ day: ready('Second') });
  });

  it('keeps a first day that is in before the device has become this person’s', async () => {
    const dana: ShellPerson = { personId: 9001, campuses: ['MNL'], accessStamp: 'dana-access' };
    const claim = mockStore.ensureIdentity.bind(mockStore);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    jest.spyOn(mockStore, 'ensureIdentity').mockImplementation(async (id) => {
      await held;
      return claim(id);
    });
    render(app(page(ready('First'), 'dana-access'), { confirmed: dana }));
    await settle();
    expect(await kept(dana)).toBeNull();
    release();
    await settle();
    expect(await kept(dana)).toMatchObject({ day: ready('First') });
  });

  it('does not keep a failed read, or one made with other access than was confirmed', async () => {
    await keep(RINA, ready('Saved'));
    const view = render(app(page({ state: 'error', campusName: 'Manila' })));
    await settle();
    view.rerender(app(page(ready('Widened'), 'other-access')));
    await settle();
    expect(await kept(RINA)).toMatchObject({ day: ready('Saved') });
  });

  it('takes the copy off the screen when the read in flight was made with other access', async () => {
    await keep(RINA, ready('Saved'));
    const view = render(app(<HomeLoading />));
    await settle();
    view.rerender(app(page(deferred().promise, 'narrower-access')));
    await settle();
    expect(view.container).not.toHaveTextContent('Saved 5101');
    expect(skeleton()).toBeInTheDocument();
  });

  it('adds no read of its own to an open of Home', async () => {
    const user = { contact: { id: 4021 }, rolesMap: {} };
    jest.mocked(requireV3User).mockResolvedValue(user as never);
    jest.mocked(loadHomeDay).mockResolvedValue(ready('Fresh'));
    const fetched = jest.fn();
    global.fetch = fetched;
    await mockStore.ensureIdentity(4021);
    const confirmed: ShellPerson = { personId: 4021, campuses: [], accessStamp: viewerStamp(user as never) };

    render(app(await HomePage(), { confirmed }));
    await settle();
    expect(await kept(confirmed)).toMatchObject({ day: ready('Fresh') });
    expect(requireV3User).toHaveBeenCalledTimes(1);
    expect(loadHomeDay).toHaveBeenCalledTimes(1);
    expect(loadRosterData).toHaveBeenCalledTimes(1);
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(fetched).not.toHaveBeenCalled();
  });

  it('renders a day already in hand with the page, and the skeleton for one still on its way', () => {
    expect(renderToString(app(page(ready('Fresh'))))).toContain('Fresh 5101');
    const waiting = renderToString(app(page(deferred().promise)));
    expect(waiting).toContain('Loading home');
  });
});

describe('an account switch in another tab (issue 595)', () => {
  const switchToBea = () => act(async () => {
    await keep(BEA, ready('Bea'));
  });

  it('takes the first person’s copy off the open tab, and off every view after', async () => {
    await keep(RINA, ready('Saved'));
    const view = render(app(<HomeLoading />));
    await settle();
    expect(screen.getByText('Saved 5101')).toBeInTheDocument();

    await switchToBea();
    fireEvent.focus(window);
    await settle();
    expect(view.container).not.toHaveTextContent(/Saved 5101|Bea 5101/);
    expect(skeleton()).toBeInTheDocument();

    view.unmount();
    const again = render(app(<HomeLoading />));
    await settle();
    expect(again.container).not.toHaveTextContent(/Saved 5101|Bea 5101/);
  });

  it('reads the device again for a new read, and keeps nothing under the first person', async () => {
    await keep(RINA, ready('Saved'));
    const view = render(app(<HomeLoading />));
    await settle();

    await switchToBea();
    view.rerender(app(page(deferred().promise)));
    await settle();
    expect(view.container).not.toHaveTextContent('Saved 5101');

    // The next read is made with the other session.
    view.rerender(app(page(ready('Bea new'), 'bea-access')));
    await settle();
    expect(await kept(BEA)).toMatchObject({ day: ready('Bea') });
    expect(await mockStore.currentPersonId()).toBe(BEA.personId);
  });
});
