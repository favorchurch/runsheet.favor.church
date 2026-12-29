/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import SignInPage from '@/app/signin/page';
import { OfflineSupport } from '@/v3/offline/OfflineSupport';
import { loadHome, loadSavedPlan, loadTabService, saveHome, saveTabService } from '@/v3/offline/savedCopies';
import { CLEAR_OWED_KEY, OfflineStore, createMemoryArea, type KeyValueArea } from '@/v3/offline/store';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { resolveV3Gate } from '@/v3/signin/gate';
import { SignInScreen } from '@/v3/signin/SignInScreen';
import { AccountDialog } from '../AccountDialog';

/*
 * Sign-out wipes the device copy whether or not a service worker controls the page (issue 624). jsdom has
 * none, which is the case under test.
 */
let mockStore: OfflineStore;
let mockCookies: Record<string, string> = {};
jest.mock('@/v3/offline/store', () => ({
  ...jest.requireActual('@/v3/offline/store'),
  getOfflineStore: async () => mockStore,
}));
jest.mock('next/headers', () => ({ cookies: async () => ({ has: (name: string) => name in mockCookies, get: (name: string) => (name in mockCookies ? { value: mockCookies[name] } : undefined) }) }));
jest.mock('next/navigation', () => ({ redirect: jest.fn(), usePathname: () => '/signin', useRouter: () => ({}) }));
jest.mock('@/v3/signin/gate', () => ({ resolveV3Gate: jest.fn() }));
jest.mock('@/v3/shell/V3Root', () => ({ V3Root: ({ children }: { children: unknown }) => children }));

const assign = jest.fn();
const realLocation = window.location;
let area: KeyValueArea;

beforeAll(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, assign, replace: jest.fn() } });
});
afterAll(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
});
beforeEach(async () => {
  jest.clearAllMocks();
  window.localStorage.clear();
  mockCookies = {};
  area = createMemoryArea();
  mockStore = new OfflineStore(area);
  await mockStore.ensureIdentity(4021);
  await area.put('plans', '4021|MNL|2291', { personId: 4021 });
  await area.put('plans', 'view|home', { personId: 4021 });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
const kept = async () => [await mockStore.currentPersonId(), await area.keys('plans')];
const dialog = () => <AccountDialog open onClose={() => undefined} user={{ name: 'Rina Torres', initials: 'RT', campus: 'Manila' }} />;
const signOut = () => screen.getByRole('link', { name: 'Sign out' });

describe('Sign out in the account sheet', () => {
  it('empties the device before it leaves, and then leaves', async () => {
    render(dialog());
    let leftWith: unknown;
    assign.mockImplementation(() => {
      leftWith = area.keys('plans');
    });
    fireEvent.click(signOut());
    await settle();
    expect(await kept()).toEqual([null, []]);
    expect(assign).toHaveBeenCalledWith('/api/auth/logout');
    expect(await leftWith).toEqual([]);
    expect(window.localStorage.getItem(CLEAR_OWED_KEY)).toBeNull();
  });

  it('still empties the device and leaves when the browser refuses storage', async () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      jest.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('SecurityError');
      });
    }
    render(dialog());
    fireEvent.click(signOut());
    await settle();
    expect(await kept()).toEqual([null, []]);
    expect(assign).toHaveBeenCalledWith('/api/auth/logout');
  });

  it('leaves through the route that clears it when the device store never answers', async () => {
    jest.spyOn(mockStore, 'clear').mockReturnValue(new Promise<boolean>(() => undefined));
    render(dialog());
    jest.useFakeTimers();
    fireEvent.click(signOut());
    await act(async () => jest.advanceTimersByTimeAsync(500));
    expect(assign).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTimeAsync(5000));
    expect(assign.mock.calls).toEqual([['/api/device-clear']]);
  });

  it.each([
    ['refuses the clear', () => jest.spyOn(mockStore, 'clear').mockRejectedValue(new Error('QuotaExceededError'))],
    ['cannot be opened, so only memory was cleared', () => void (mockStore = new OfflineStore(createMemoryArea(), false))],
  ])('leaves through the route that clears it when the device store %s', async (_name, broken) => {
    broken();
    render(dialog());
    fireEvent.click(signOut());
    await settle();
    expect(assign.mock.calls).toEqual([['/api/device-clear']]);
  });

  it('stays a plain link, left to the browser for a new tab', async () => {
    render(dialog());
    expect(signOut()).toHaveAttribute('href', '/api/auth/logout');
    expect(fireEvent.click(signOut(), { metaKey: true })).toBe(true);
    await settle();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('Sign out with a device store that is stuck', () => {
  const posted = jest.fn();
  beforeEach(() => {
    Object.defineProperty(window.navigator, 'serviceWorker', { configurable: true, value: { controller: { postMessage: posted } } });
  });
  afterEach(() => {
    delete (window.navigator as { serviceWorker?: unknown }).serviceWorker;
  });

  it('asks the service worker to clear before leaving, without waiting for the store, and leaves within the limit', async () => {
    jest.spyOn(mockStore, 'clear').mockReturnValue(new Promise<boolean>(() => undefined));
    render(dialog());
    jest.useFakeTimers();
    fireEvent.click(signOut());
    expect(posted).toHaveBeenCalledWith({ type: 'clear' });
    expect(assign).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTimeAsync(1_500));
    // Not straight to the sign-out: the copies are still there.
    expect(assign.mock.calls).toEqual([['/api/device-clear']]);
    expect(posted.mock.invocationCallOrder[0]).toBeLessThan(assign.mock.invocationCallOrder[0]);
  });

  it('leaves through the clearing route when the device database never opens', async () => {
    mockStore = new Promise<OfflineStore>(() => undefined) as unknown as OfflineStore;
    render(dialog());
    jest.useFakeTimers();
    fireEvent.click(signOut());
    await act(async () => jest.advanceTimersByTimeAsync(1_500));
    expect(assign.mock.calls).toEqual([['/api/device-clear']]);
  });

  it('ends with an empty store once /signin clears again', async () => {
    jest.spyOn(mockStore, 'clear').mockReturnValueOnce(new Promise<boolean>(() => undefined));
    const view = render(dialog());
    jest.useFakeTimers();
    fireEvent.click(signOut());
    await act(async () => jest.advanceTimersByTimeAsync(1_500));
    jest.useRealTimers();
    // Still on the device, and nobody's until the clear it owes is done.
    expect(await kept()).toEqual([null, ['4021|MNL|2291', 'view|home']]);
    view.unmount();

    mockCookies = { runsheet_signed_out: '1' };
    jest.mocked(resolveV3Gate).mockResolvedValue({ state: 'signedOut' });
    render((await SignInPage({ searchParams: Promise.resolve({}) })) as ReactElement);
    await settle();
    expect(await kept()).toEqual([null, []]);
    expect(posted).toHaveBeenCalledTimes(2);
  });
});

describe('Sign out from the sign-in screen states', () => {
  it.each([
    ['failed', 'Sign out'],
    ['ineligible', 'Sign in with a different email'],
  ] as const)('empties the device before leaving the %s screen', async (state, name) => {
    render(<SignInScreen state={state} />);
    fireEvent.click(screen.getByRole('link', { name }));
    await settle();
    expect(await kept()).toEqual([null, []]);
    expect(assign).toHaveBeenCalledWith('/api/auth/logout');
  });
});

describe('/signin', () => {
  const open = async (state: 'signedOut' | 'failed', cookies: Record<string, string>) => {
    mockCookies = cookies;
    jest.mocked(resolveV3Gate).mockResolvedValue({ state });
    render((await SignInPage({ searchParams: Promise.resolve({}) })) as ReactElement);
    await settle();
  };

  it('empties the device when it was reached by signing out on purpose', async () => {
    await open('signedOut', { runsheet_signed_out: '1' });
    expect(await kept()).toEqual([null, []]);
  });

  it.each([
    ['a session that ran out', 'signedOut', {}],
    ['a failed access check', 'failed', { runsheet_signed_out: '1' }],
  ] as const)('keeps it after %s', async (_name, state, cookies) => {
    await open(state, cookies);
    expect(await kept()).toEqual([4021, ['4021|MNL|2291', 'view|home']]);
  });
});

/*
 * A store that does not answer leaves through /api/device-clear. A browser that ignores its header still has
 * the clear owed: nothing is read or saved until a later load has done it.
 */
describe('Sign out that leaves before the device is cleared', () => {
  const CHANNEL = 2291;
  const person = (personId: number) => ({ personId, accessStamp: 'stamp' });
  const day = { state: 'none', campusName: 'Manila' } as const;
  const home = { day, campus: 'MNL', readAt: '2026-12-27T01:00:00.000Z' } as const;
  const entry = {
    channelId: CHANNEL,
    plan: fixturePlan({ canEdit: true, channelId: CHANNEL }),
    title: 'Sunday Service',
    sub: 'Sun 27 Dec',
    songs: {},
    confirmedAt: '2026-12-27T01:00:00.000Z',
    stamp: 'stamp',
  };

  /** Every kind of copy and an offline change, for one person. */
  async function fill(store: OfflineStore, personId: number) {
    const identity = { personId, campus: 'MNL' };
    await store.ensureIdentity(personId);
    await saveHome(person(personId), home, store);
    await saveTabService(person(personId), { channelId: CHANNEL, timeZone: 'Asia/Manila' }, new Date(), store);
    await store.savePlan(identity, entry);
    await store.saveDraft({ version: 1, ...identity, channelId: CHANNEL, base: entry.plan, fields: [], moves: [], status: 'local', updatedAt: entry.confirmedAt });
  }

  const read = async (store: OfflineStore, personId: number) => [
    await loadHome(person(personId), store),
    await loadTabService(person(personId), new Date(), store),
    await loadSavedPlan(person(personId), CHANNEL, store),
    await store.loadPlan({ personId, campus: 'MNL' }, CHANNEL),
    await store.loadDraft({ personId, campus: 'MNL' }, CHANNEL),
    await store.listPlans(personId),
    await store.currentPersonId(),
  ];
  const NOTHING = [null, null, null, null, null, [], null];
  const onDevice = async () => [await area.keys('plans'), await area.keys('drafts')];
  const everything = async () =>
    Promise.all(
      (['plans', 'drafts'] as const).map(async (name) => Promise.all((await area.keys(name)).map(async (key) => [key, await area.get(name, key)]))),
    );

  /** The same device, through a connection whose clears wait until released. */
  function stuck() {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = () => resolve();
    });
    const through: KeyValueArea = {
      ...area,
      clear: async (store, onlyIf) => {
        await held;
        await area.clear(store, onlyIf);
      },
    };
    return { store: new OfflineStore(through), release };
  }

  async function signOutWhileStuck(store: OfflineStore) {
    mockStore = store;
    const view = render(dialog());
    jest.useFakeTimers();
    fireEvent.click(signOut());
    await act(async () => jest.advanceTimersByTimeAsync(1_500));
    jest.useRealTimers();
    expect(assign).toHaveBeenCalledWith('/api/device-clear');
    view.unmount();
  }

  // Each case signs in a person of its own: a claim is remembered for the life of the page.
  it.each([
    ['the same person', 7001, 7001],
    ['another person', 7002, 7003],
  ])('shows and lists nothing old to %s, and empties the device before the first save', async (_name, before, next) => {
    area = createMemoryArea();
    await fill(new OfflineStore(area), before);
    const first = stuck();
    await signOutWhileStuck(first.store);
    expect((await onDevice())[0]).not.toEqual([]);

    // The next load meets a store that is stuck too: it shows and saves no copy.
    const load = stuck();
    mockStore = load.store;
    const held = await everything();
    render(<OfflineSupport personId={next} />);
    await settle();
    expect(await read(load.store, before)).toEqual(NOTHING);
    expect(await read(load.store, next)).toEqual(NOTHING);
    // Changed or new copies, for both: none of them may land.
    for (const personId of [before, next]) {
      const identity = { personId, campus: 'MNL' };
      await saveHome(person(personId), { ...home, readAt: '2026-12-28T01:00:00.000Z' }, load.store);
      await load.store.savePlan(identity, { ...entry, title: 'Changed' });
      await load.store.savePlan(identity, { ...entry, channelId: 9999 });
      await load.store.saveDraft({ version: 1, ...identity, channelId: 9999, base: entry.plan, fields: [], moves: [], status: 'local', updatedAt: entry.confirmedAt });
    }
    expect(await everything()).toEqual(held);

    load.release();
    await settle();
    // Claimed, and nothing was saved yet.
    expect(await onDevice()).toEqual([[], []]);
    expect(await load.store.currentPersonId()).toBe(next);
    expect(window.localStorage.getItem(CLEAR_OWED_KEY)).toBeNull();
    await saveHome(person(next), home, load.store);
    expect(await loadHome(person(next), load.store)).not.toBeNull();
  });

  it('keeps what the next sign-in saved when the old clear finishes late', async () => {
    area = createMemoryArea();
    await fill(new OfflineStore(area), 7004);
    const signedOut = stuck();
    await signOutWhileStuck(signedOut.store);

    const next = new OfflineStore(area);
    await fill(next, 7005);
    const held = await onDevice();
    signedOut.release();
    await settle();
    expect(await onDevice()).toEqual(held);
    expect(await next.currentPersonId()).toBe(7005);
  });

  it('leaves a newer sign-out owed when an older clear was overtaken part way', async () => {
    area = createMemoryArea();
    const through: KeyValueArea = {
      ...area,
      clear: async (store, onlyIf) => {
        // Another clear finished before the first part, and someone signed out again before the second.
        if (store === 'meta') window.localStorage.removeItem(CLEAR_OWED_KEY);
        if (store === 'plans') window.localStorage.setItem(CLEAR_OWED_KEY, '1');
        await area.clear(store, onlyIf);
      },
    };
    window.localStorage.setItem(CLEAR_OWED_KEY, '1');
    expect(await new OfflineStore(through).clear(true)).toBe(false);
    expect(window.localStorage.getItem(CLEAR_OWED_KEY)).not.toBeNull();
  });

  it('keeps the clear owed when the device refuses it', async () => {
    const through: KeyValueArea = { ...createMemoryArea(), clear: () => Promise.reject(new Error('QuotaExceededError')) };
    window.localStorage.setItem(CLEAR_OWED_KEY, '1');
    await expect(new OfflineStore(through).clear(true)).rejects.toThrow('QuotaExceededError');
    expect(window.localStorage.getItem(CLEAR_OWED_KEY)).not.toBeNull();
  });

  it('claims nothing when another tab finished the owed clear while this load waited', async () => {
    area = createMemoryArea();
    await fill(new OfflineStore(area), 7006);
    await signOutWhileStuck(stuck().store);

    const late = stuck();
    const claim = late.store.ensureIdentity(7006);
    const next = new OfflineStore(area);
    await fill(next, 7007);
    const held = await onDevice();
    late.release();
    expect(await claim).toBe(false);
    expect(await onDevice()).toEqual(held);
    expect(await next.currentPersonId()).toBe(7007);
  });

  it('keeps the clear owed when the device database cannot be opened', async () => {
    area = createMemoryArea();
    await fill(new OfflineStore(area), 7008);
    await signOutWhileStuck(stuck().store);
    await new OfflineStore(createMemoryArea(), false).clear(true);
    expect(window.localStorage.getItem(CLEAR_OWED_KEY)).not.toBeNull();
  });

  it('has /signin finish an owed clear, also without the signed-out cookie', async () => {
    area = createMemoryArea();
    await fill(new OfflineStore(area), 7009);
    await signOutWhileStuck(stuck().store);
    mockStore = new OfflineStore(area);
    jest.mocked(resolveV3Gate).mockResolvedValue({ state: 'failed' });
    render((await SignInPage({ searchParams: Promise.resolve({}) })) as ReactElement);
    await settle();
    expect(await onDevice()).toEqual([[], []]);
    expect(window.localStorage.getItem(CLEAR_OWED_KEY)).toBeNull();
  });
});
