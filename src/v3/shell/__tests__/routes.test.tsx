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
import { RAIL_COOKIE } from '../railPreference';

jest.mock('next/headers', () => ({ headers: jest.fn(), cookies: jest.fn() }));
jest.mock('next/navigation', () => ({
  usePathname: jest.fn(() => '/roster'),
  redirect: jest.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT: ${url}`);
  }),
}));
jest.mock('@/v3/signin/gate', () => ({ resolveV3Gate: jest.fn() }));
// Styles and next/font are build-time only.
jest.mock('@/v3/shell/V3Root', () => ({
  V3Root: ({ children }: { children: React.ReactNode }) => <div className="v3">{children}</div>,
}));
jest.mock('@auth0/nextjs-auth0/client', () => ({ UserProvider: ({ children }: any) => children }));
jest.mock('@/app/globals.css', () => ({}));
jest.mock('@/components/providers/ReactQueryProvider', () => ({ ReactQueryProvider: ({ children }: any) => children }));

const mockGate = jest.mocked(resolveV3Gate);
const mockHeaders = jest.mocked(headers);
const mockCookies = jest.mocked(cookies);
const mockRedirect = jest.mocked(redirect);

function requestTo(path: string | null, rail?: string) {
  mockHeaders.mockResolvedValue(new Headers(path === null ? {} : { 'x-runsheet-path': path }) as any);
  mockCookies.mockResolvedValue({ get: (name: string) => (name === RAIL_COOKIE && rail ? { value: rail } : undefined) } as any);
}

const ALLOWED = {
  state: 'allowed' as const,
  user: { sub: '1', email: 'mara@example.test', contact: { id: 1, fullName: 'Mara Santos', campusId: 1 } } as any,
};

beforeEach(() => {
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
    ['ineligible', 'This account has no Runsheet Studio access'],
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

  it('shows the signed-out state with one sign-in action', async () => {
    mockGate.mockResolvedValueOnce({ state: 'signedOut' });
    render(await SignInPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with Rock' })).toBeInTheDocument();
  });

  it.each([
    [{ returnTo: '/services/42' }],
    [{ returnTo: ['/services/42', '/roster'] }],
  ])('hands the return path %j to the sign-in action', async (params) => {
    const assign = jest.fn();
    const realLocation = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, assign } });
    try {
      mockGate.mockResolvedValueOnce({ state: 'signedOut' });
      render(await SignInPage({ searchParams: Promise.resolve(params) }));
      screen.getByRole('button', { name: 'Sign in with Rock' }).click();
      expect(assign).toHaveBeenCalledWith('/api/auth/login?returnTo=%2Fservices%2F42');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
    }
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
