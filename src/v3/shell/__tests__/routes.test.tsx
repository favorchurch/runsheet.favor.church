/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import V3Layout from '@/app/(v3)/layout';
import SignInPage from '@/app/signin/page';
import { metadata as rootMetadata } from '@/app/layout';
import { resolveV3Gate } from '@/v3/signin/gate';
import { ATTEMPT_COOKIE, SIGNED_OUT_COOKIE, VERSION_RETURN_COOKIE } from '@/v3/signin/signInFlow';
import { RAIL_COOKIE } from '../railPreference';
import { resetReadAccessForTests } from '../readAccess';

jest.mock('next/headers', () => ({ headers: jest.fn(), cookies: jest.fn() }));
jest.mock('next/navigation', () => ({
  usePathname: jest.fn(() => '/roster'),
  useRouter: () => ({ refresh: jest.fn() }),
  redirect: jest.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT: ${url}`);
  }),
}));
jest.mock('@/server-actions/v3/shell/readLiveNavigation', () => ({ readLiveNavigation: jest.fn(async () => []) }));
jest.mock('@/v3/signin/gate', () => ({ resolveV3Gate: jest.fn() }));
// Styles and next/font are build-time only.
jest.mock('@/v3/shell/V3Root', () => ({
  V3Root: ({ children }: { children: React.ReactNode }) => <div className="v3">{children}</div>,
}));
jest.mock('@/app/globals.css', () => ({}));

const mockGate = jest.mocked(resolveV3Gate);
const mockHeaders = jest.mocked(headers);
const mockCookies = jest.mocked(cookies);
const mockRedirect = jest.mocked(redirect);

/** The cookies /signin reads. */
function signInCookies(...names: string[]) {
  mockCookies.mockResolvedValue({ has: (name: string) => names.includes(name), get: () => undefined } as any);
}

function requestTo(path: string | null, rail?: string) {
  mockHeaders.mockResolvedValue(new Headers(path === null ? {} : { 'x-runsheet-path': path }) as any);
  mockCookies.mockResolvedValue({ get: (name: string) => (name === RAIL_COOKIE && rail ? { value: rail } : undefined) } as any);
}

const ALLOWED = {
  state: 'allowed' as const,
  user: { sub: '1', email: 'mara@example.test', contact: { id: 1, fullName: 'Mara Santos', campusId: 1 } } as any,
};

beforeEach(() => {
  // Each case is a page load of its own.
  resetReadAccessForTests();
  jest.clearAllMocks();
});

describe('(v3) layout gate', () => {
  it('sends a signed-out visitor to /signin with the requested path', async () => {
    requestTo('/services/42?view=Band');
    mockGate.mockResolvedValueOnce({ state: 'signedOut' });
    await expect(V3Layout({ children: <p>secret</p> })).rejects.toThrow(
      'NEXT_REDIRECT: /signin?returnTo=%2Fservices%2F42%3Fview%3DBand',
    );
  });

  it('drops an unsafe requested path from the sign-in redirect', async () => {
    requestTo('//evil.example');
    mockGate.mockResolvedValueOnce({ state: 'signedOut' });
    await expect(V3Layout({ children: <p>secret</p> })).rejects.toThrow('NEXT_REDIRECT: /signin');
    expect(mockRedirect).toHaveBeenCalledWith('/signin');
  });

  it('falls back to a plain /signin redirect when the path header is missing', async () => {
    requestTo(null);
    mockGate.mockResolvedValueOnce({ state: 'signedOut' });
    await expect(V3Layout({ children: <p>secret</p> })).rejects.toThrow('NEXT_REDIRECT: /signin');
    expect(mockRedirect).toHaveBeenCalledWith('/signin');
  });

  it.each([
    ['failed', 'We could not check your access'],
    ['ineligible', 'No Runsheet Studio access'],
  ] as const)('renders the %s sign-in state in place of the page', async (state, heading) => {
    requestTo('/roster');
    mockGate.mockResolvedValueOnce({ state, email: 'x@example.test' });
    render(await V3Layout({ children: <p>secret</p> }));
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    expect(screen.queryByText('secret')).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it('wraps the page in the shell for an allowed person, with the saved rail state', async () => {
    requestTo('/roster', 'collapsed');
    mockGate.mockResolvedValueOnce(ALLOWED);
    const { container } = render(await V3Layout({ children: <p>page body</p> }));
    expect(screen.getByRole('main')).toHaveTextContent('page body');
    expect(screen.getAllByRole('button', { name: 'Account: Mara Santos' }).length).toBeGreaterThan(0);
    expect(container.querySelector('.v3-shell')).toHaveClass('v3-rail-min');
    expect(screen.getAllByRole('link', { name: 'Roster' })[0]).toHaveAttribute('aria-current', 'page');
  });

  it('renders the rail expanded without the cookie', async () => {
    requestTo(null);
    mockGate.mockResolvedValueOnce(ALLOWED);
    const { container } = render(await V3Layout({ children: <p>page body</p> }));
    expect(container.querySelector('.v3-shell')).not.toHaveClass('v3-rail-min');
  });
});

describe('/signin page', () => {
  const replace = jest.fn();
  const assign = jest.fn();
  const realLocation = window.location;

  beforeAll(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, assign, replace } });
  });
  afterAll(() => {
    Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  });
  beforeEach(() => signInCookies());

  async function land(params: { returnTo?: string | string[]; problem?: string | string[] } = {}) {
    mockGate.mockResolvedValueOnce({ state: 'signedOut' });
    return render(await SignInPage({ searchParams: Promise.resolve(params) }));
  }

  it.each([
    ['a plain landing', {}, '/api/auth/login?returnTo=%2F'],
    ['a deep link with a query', { returnTo: '/services/42?view=Band&x=1' }, '/api/auth/login?returnTo=%2Fservices%2F42%3Fview%3DBand%26x%3D1'],
    ['an off-site return path', { returnTo: '//evil.example' }, '/api/auth/login?returnTo=%2F'],
  ])('starts sign-in by itself for %s', async (_name, params, href) => {
    await land(params);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith(href);
  });

  it.each([
    ['after Sign out', [SIGNED_OUT_COOKIE], {}, null],
    ['after Sign out with an attempt cookie too', [SIGNED_OUT_COOKIE, ATTEMPT_COOKIE], {}, null],
    ['with an attempt cookie', [ATTEMPT_COOKIE], {}, /^Sign-in did not finish\./],
    ['after a refusal', [], { problem: 'denied' }, /^Your sign-in was refused\./],
    ['after Sign out, then a refusal', [SIGNED_OUT_COOKIE, ATTEMPT_COOKIE], { problem: 'denied' }, /^Your sign-in was refused\./],
    ['after Sign out, then a failure', [SIGNED_OUT_COOKIE, ATTEMPT_COOKIE], { problem: 'failed' }, /^Sign-in did not finish\./],
    ['after a refusal, repeated parameter', [], { problem: ['denied', 'failed'] }, /^Your sign-in was refused\./],
    ['after a failure', [], { problem: 'failed' }, /^Sign-in did not finish\./],
    ['with an unknown problem', [], { problem: '<script>' }, /^Sign-in did not finish\./],
  ])('shows the button and does not start %s', async (_name, jar, params, note) => {
    signInCookies(...jar);
    const { container } = await land(params);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).not.toHaveAttribute('aria-busy');
    if (note) expect(container.querySelector('.v3-note')).toHaveTextContent(note);
    else expect(container.querySelector('.v3-note')).toBeNull();
  });

  it.each([
    ['collapsed', true],
    ['', false],
  ])('shows the skeleton with the saved rail (%p) while it starts', async (rail, collapsed) => {
    mockCookies.mockResolvedValue({ has: () => false, get: (name: string) => (name === RAIL_COOKIE && rail ? { value: rail } : undefined) } as any);
    const { container } = await land({ returnTo: '/roster' });
    expect(container.querySelector('.v3-shell')?.classList.contains('v3-rail-min')).toBe(collapsed);
    expect(screen.getByRole('heading', { level: 1, name: 'Roster' })).toBeInTheDocument();
  });

  it.each(['failed', 'ineligible'] as const)('never starts from the %s state', async (state) => {
    mockGate.mockResolvedValueOnce({ state });
    render(await SignInPage({ searchParams: Promise.resolve({}) }));
    expect(replace).not.toHaveBeenCalled();
  });

  it('sends an allowed person on from a stale callback result', async () => {
    mockGate.mockResolvedValueOnce(ALLOWED);
    await expect(
      SignInPage({ searchParams: Promise.resolve({ returnTo: '/roster', problem: 'failed' }) }),
    ).rejects.toThrow('NEXT_REDIRECT: /roster');
  });

  it('redirects someone already allowed to the safe return path', async () => {
    mockGate.mockResolvedValueOnce(ALLOWED);
    await expect(SignInPage({ searchParams: Promise.resolve({ returnTo: '/services/42' }) })).rejects.toThrow(
      'NEXT_REDIRECT: /services/42',
    );
  });

  it('never redirects an allowed person off-site', async () => {
    mockGate.mockResolvedValueOnce(ALLOWED);
    await expect(
      SignInPage({ searchParams: Promise.resolve({ returnTo: ['https://evil.example', '/x'] }) }),
    ).rejects.toThrow('NEXT_REDIRECT: /');
    expect(mockRedirect).toHaveBeenCalledWith('/');
  });

  it.each([
    ['the page the version sign-out kept', '/services/42?view=Band', {}, '/api/auth/login?returnTo=%2Fservices%2F42%3Fview%3DBand'],
    ['the page asked for, before the one kept', '/services/42', { returnTo: '/roster' }, '/api/auth/login?returnTo=%2Froster'],
    ['Home for a kept value that is no page of this site', '//outside.example', {}, '/api/auth/login?returnTo=%2F'],
  ])('comes back to %s', async (_what, kept, params, href) => {
    mockCookies.mockResolvedValue({ has: () => false, get: (name: string) => (name === VERSION_RETURN_COOKIE ? { value: kept } : undefined) } as any);
    mockGate.mockResolvedValueOnce({ state: 'signedOut' });
    render(await SignInPage({ searchParams: Promise.resolve(params) }));
    expect(replace).toHaveBeenCalledWith(href);
  });

  it('leaves the kept page alone for someone signed in whose access could not be checked', async () => {
    const get = jest.fn(() => ({ value: '/services/42' }));
    mockCookies.mockResolvedValue({ has: () => false, get } as any);
    mockGate.mockResolvedValueOnce({ state: 'failed' });
    render(await SignInPage({ searchParams: Promise.resolve({}) }));
    expect(get).not.toHaveBeenCalled();
  });

  it('shows the signed-out state with one sign-in action', async () => {
    signInCookies(SIGNED_OUT_COOKIE);
    mockGate.mockResolvedValueOnce({ state: 'signedOut' });
    render(await SignInPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeInTheDocument();
  });

  it.each([
    [{ returnTo: '/services/42' }],
    [{ returnTo: ['/services/42', '/roster'] }],
  ])('hands the return path %j to the sign-in action', async (params) => {
    signInCookies(SIGNED_OUT_COOKIE);
    await land(params);
    screen.getByRole('button', { name: 'Sign in with Rock' }).click();
    expect(assign).toHaveBeenCalledWith('/api/auth/login?returnTo=%2Fservices%2F42');
  });

  it('shows the no-access state with the account email', async () => {
    mockGate.mockResolvedValueOnce({ state: 'ineligible', email: 'jun@example.test' });
    render(await SignInPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText('jun@example.test')).toBeInTheDocument();
  });
});

describe('metadata', () => {
  it('names the product Runsheet Studio in titles', () => {
    expect(rootMetadata.title).toEqual({ default: 'Runsheet Studio', template: '%s · Runsheet Studio' });
    expect(rootMetadata.applicationName).toBe('Runsheet Studio');
  });
});
