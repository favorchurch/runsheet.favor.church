/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import SignInPage from '@/app/signin/page';
import { OfflineSupport } from '@/v3/offline/OfflineSupport';
import { STORAGE_KEY_VIEW_MODE } from '@/lib/userPreferences';
import { DRAFT_DB_NAME } from '@/v3/draft/device/store';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { loadHome, loadSavedPlan, loadTabService, saveHome, saveTabService } from '@/v3/offline/savedCopies';
import { CLEAR_OWED_KEY, OfflineStore, createMemoryArea, openArea, openIndexedDbArea, type KeyValueArea } from '@/v3/offline/store';
import { saveUnsaved, siteStorage, unsavedKey } from '@/v3/sync/unsavedStore';
import { LOOK_KEY } from '@/v3/type-controls/look';
import { COMPARE_RETURN_STORE } from '@/v3/workspace/compareReturn';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { resolveV3Gate } from '@/v3/signin/gate';
import { SignInScreen } from '@/v3/signin/SignInScreen';
import { AccountDialog } from '../AccountDialog';
import { newLoadForTests } from '../readAccess';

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
/** /api/device-clear. It answers at once, in a browser that ignores its header. */
const request = jest.fn();
const CLEAR_REQUEST = ['/api/device-clear', { method: 'POST', credentials: 'same-origin', cache: 'no-store' }];
const realFetch = globalThis.fetch;
const realLocation = window.location;
let area: KeyValueArea;

beforeAll(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, assign, replace: jest.fn() } });
});
afterAll(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  globalThis.fetch = realFetch;
});
beforeEach(async () => {
  // Each case is a page load of its own.
  newLoadForTests();
  jest.clearAllMocks();
  assign.mockReset();
  request.mockReset().mockResolvedValue({ status: 204 });
  globalThis.fetch = request;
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

  it('forgets the compares this tab remembered', async () => {
    window.sessionStorage.setItem(COMPARE_RETURN_STORE, '{"k":{"key":"k"}}');
    render(dialog());
    fireEvent.click(signOut());
    await settle();
    expect(window.sessionStorage.getItem(COMPARE_RETURN_STORE)).toBeNull();
  });

  it('makes no request to clear the site, and keeps the drafts database and the preferences', async () => {
    const factory = createFakeIndexedDb();
    const drafts = (await openArea(factory, DRAFT_DB_NAME, 1, ['drafts'] as const))!;
    await drafts.put('drafts', '4021|MNL|2291', { personId: 4021 });
    mockStore = new OfflineStore((await openIndexedDbArea(factory))!);
    await mockStore.ensureIdentity(4021);
    window.localStorage.setItem(STORAGE_KEY_VIEW_MODE, 'grid');
    window.localStorage.setItem(LOOK_KEY, 'large');
    saveUnsaved(siteStorage(), unsavedKey(4021, 2291), [{ itemId: 1, field: 'ACTIVITYTITLE', value: 'Sermon', base: '' }]);

    render(dialog());
    fireEvent.click(signOut());
    // The fake database answers one step per tick, so this takes more ticks than the memory store.
    await waitFor(() => expect(assign.mock.calls).toEqual([['/api/auth/logout']]));
    expect(request).not.toHaveBeenCalled();
    expect(await mockStore.currentPersonId()).toBeNull();
    expect(await drafts.keys('drafts')).toEqual(['4021|MNL|2291']);
    expect(window.localStorage.getItem(STORAGE_KEY_VIEW_MODE)).toBe('grid');
    expect(window.localStorage.getItem(LOOK_KEY)).toBe('large');
    expect(window.localStorage.getItem(unsavedKey(4021, 2291))).not.toBeNull();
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

  it.each([
    ['refuses the clear', () => jest.spyOn(mockStore, 'clear').mockRejectedValue(new Error('QuotaExceededError'))],
    ['cannot be opened, so only memory was cleared', () => void (mockStore = new OfflineStore(createMemoryArea(), false))],
  ])('asks the browser to clear, then leaves, when the device store %s', async (_name, broken) => {
    broken();
    render(dialog());
    fireEvent.click(signOut());
    await settle();
    expect(request.mock.calls).toEqual([CLEAR_REQUEST]);
    expect(assign.mock.calls).toEqual([['/api/auth/logout']]);
    expect(request.mock.invocationCallOrder[0]).toBeLessThan(assign.mock.invocationCallOrder[0]);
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
    expect(assign).toHaveBeenCalledWith('/api/auth/logout');
    expect(posted.mock.invocationCallOrder[0]).toBeLessThan(assign.mock.invocationCallOrder[0]);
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
    newLoadForTests();
    expect(await kept()).toEqual([4021, ['4021|MNL|2291', 'view|home']]);
  });
});

describe('Sign out with a stuck device store and no service worker', () => {
  beforeEach(() => {
    jest.spyOn(mockStore, 'clear').mockReturnValue(new Promise<boolean>(() => undefined));
  });

  const press = async () => {
    render(dialog());
    jest.useFakeTimers();
    fireEvent.click(signOut());
  };
  const after = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));

  it('asks the browser to clear once its own clear has had a second, and leaves with the device empty', async () => {
    // As a browser that honours the header: the device database and the site's storage go.
    request.mockImplementation(async () => {
      for (const name of ['meta', 'plans', 'drafts'] as const) await area.clear(name);
      window.localStorage.clear();
      window.sessionStorage.clear();
      return { status: 204 };
    });
    let leftWith: Promise<string[]> | undefined;
    assign.mockImplementation(() => {
      leftWith = area.keys('plans');
    });
    await press();
    await after(999);
    expect(request).not.toHaveBeenCalled();
    await after(1);
    expect(request.mock.calls).toEqual([CLEAR_REQUEST]);
    expect(assign.mock.calls).toEqual([['/api/auth/logout']]);
    expect(await leftWith).toEqual([]);
    expect(window.localStorage.getItem(CLEAR_OWED_KEY)).toBeNull();
  });

  it('asks the same when the device database never opens', async () => {
    mockStore = new Promise<OfflineStore>(() => undefined) as unknown as OfflineStore;
    await press();
    await after(1_000);
    expect(request.mock.calls).toEqual([CLEAR_REQUEST]);
    expect(assign.mock.calls).toEqual([['/api/auth/logout']]);
  });

  it('still leaves within the one limit when the request hangs too, with the clear still owed', async () => {
    request.mockReturnValue(new Promise(() => undefined));
    await press();
    await after(1_000);
    expect(request.mock.calls).toEqual([CLEAR_REQUEST]);
    await after(499);
    expect(request.mock.calls).toEqual([CLEAR_REQUEST]);
    expect(assign).not.toHaveBeenCalled();
    await after(1);
    expect(assign.mock.calls).toEqual([['/api/auth/logout']]);
    expect(window.localStorage.getItem(CLEAR_OWED_KEY)).not.toBeNull();
  });

  it('waits for a request that answers late, but within the limit', async () => {
    request.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ status: 204 }), 450)));
    await press();
    await after(1_449);
    expect(assign).not.toHaveBeenCalled();
    await after(1);
    expect(assign.mock.calls).toEqual([['/api/auth/logout']]);
  });

  it('still leaves at once when the request fails, with the clear still owed', async () => {
    request.mockRejectedValue(new TypeError('Failed to fetch'));
    await press();
    await after(1_000);
    expect(request.mock.calls).toEqual([CLEAR_REQUEST]);
    expect(assign.mock.calls).toEqual([['/api/auth/logout']]);
    expect(window.localStorage.getItem(CLEAR_OWED_KEY)).not.toBeNull();
  });
});

/* Only a pressed Sign out may ask the browser: its header also deletes unsaved drafts and edits. */
describe('A clear that nobody pressed Sign out for', () => {
  it.each([
    ['refuses the clear', () => jest.spyOn(mockStore, 'clear').mockRejectedValue(new Error('QuotaExceededError'))],
    ['never answers', () => jest.spyOn(mockStore, 'clear').mockReturnValue(new Promise<boolean>(() => undefined))],
  ])('makes no request to clear the site on /signin or with nobody signed in, when the device store %s', async (_name, broken) => {
    const clear = broken();
    mockCookies = { runsheet_signed_out: '1' };
    jest.mocked(resolveV3Gate).mockResolvedValue({ state: 'signedOut' });
    const signIn = (await SignInPage({ searchParams: Promise.resolve({}) })) as ReactElement;
    jest.useFakeTimers();
    render(
      <>
        {signIn}
        <OfflineSupport personId={null} />
      </>,
    );
    await act(async () => jest.advanceTimersByTimeAsync(5_000));
    expect(clear).toHaveBeenCalledTimes(2);
    expect(request).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(CLEAR_OWED_KEY)).not.toBeNull();
  });
});

/*
 * A browser that ignores the header still has the clear owed: nothing is read or saved until a later load has
 * done it.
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
    expect(assign).toHaveBeenCalledWith('/api/auth/logout');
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
