/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import SignInPage from '@/app/signin/page';
import { OfflineStore, createMemoryArea, type KeyValueArea } from '@/v3/offline/store';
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
  mockCookies = {};
  area = createMemoryArea();
  mockStore = new OfflineStore(area);
  await mockStore.ensureIdentity(4021);
  await area.put('plans', '4021|MNL|2291', { personId: 4021 });
  await area.put('plans', 'view|home', { personId: 4021 });
});
afterEach(() => jest.useRealTimers());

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
  });

  it('still leaves when the device store never answers', async () => {
    jest.spyOn(mockStore, 'clear').mockReturnValue(new Promise<void>(() => undefined));
    render(dialog());
    jest.useFakeTimers();
    fireEvent.click(signOut());
    await act(async () => jest.advanceTimersByTimeAsync(500));
    expect(assign).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTimeAsync(5000));
    expect(assign).toHaveBeenCalledWith('/api/auth/logout');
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
    jest.spyOn(mockStore, 'clear').mockReturnValue(new Promise<void>(() => undefined));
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
    jest.spyOn(mockStore, 'clear').mockReturnValueOnce(new Promise<void>(() => undefined));
    const view = render(dialog());
    jest.useFakeTimers();
    fireEvent.click(signOut());
    await act(async () => jest.advanceTimersByTimeAsync(1_500));
    jest.useRealTimers();
    expect(await kept()).toEqual([4021, ['4021|MNL|2291', 'view|home']]);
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
