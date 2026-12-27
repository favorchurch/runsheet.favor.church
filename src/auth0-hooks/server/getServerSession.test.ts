import { getSession } from '@auth0/nextjs-auth0';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { REQUEST_PATH_HEADER } from '@/v3/signin/returnTo';
import { runAsCaller, type CallerSession } from './callerSession';
import { getServerSession, requireServerSession } from './getServerSession';

// Jest has no React render scope, so React's real `cache()` passes through. This stand-in memoizes as one request scope
// does, and is reset to start the next request. The list is on globalThis because this factory runs before the file does.
function startNewRequest() {
  ((globalThis as any).mockRequestScopeResets ?? []).forEach((reset: () => void) => reset());
}
jest.mock('react', () => ({
  ...(jest.requireActual('react') as object),
  cache: (fn: () => unknown) => {
    let memo: { value: unknown } | undefined;
    ((globalThis as any).mockRequestScopeResets ??= []).push(() => {
      memo = undefined;
    });
    return () => (memo ??= { value: fn() }).value;
  },
}));
jest.mock('@auth0/nextjs-auth0', () => ({ getSession: jest.fn() }));
jest.mock('next/headers', () => ({ headers: jest.fn() }));
jest.mock('next/navigation', () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT: ${url}`);
  }),
}));

const mockSession = jest.mocked(getSession);
const mockRedirect = jest.mocked(redirect);

function requestTo(path?: string) {
  jest.mocked(headers).mockResolvedValue(new Headers(path ? { [REQUEST_PATH_HEADER]: path } : {}) as any);
}

beforeEach(() => {
  jest.clearAllMocks();
  startNewRequest();
});

describe('getServerSession for a caller', () => {
  const caller = (personId: number, over: Record<string, unknown> = {}) =>
    ({
      personId,
      personIds: [personId],
      contact: { id: personId, firstName: 'Test', nickName: '', lastName: `Person${personId}`, fullName: '', email: `p${personId}@example.test` },
      ...over,
    }) as unknown as CallerSession;
  const claims = (personId: number) => ({
    name: `Test Person${personId}`,
    email: `p${personId}@example.test`,
    'https://auth.favor.church/rock_person_id': personId,
    'https://auth.favor.church/rock_person_found': true,
    'https://auth.favor.church/rock_person_ids': [personId],
  });

  it('is made from the caller, with no cookie read', async () => {
    await expect(runAsCaller(caller(1), () => getServerSession())).resolves.toEqual({ user: claims(1) });
    await expect(runAsCaller(caller(1, { sub: 'auth0|1' }), () => getServerSession())).resolves.toEqual({
      user: { ...claims(1), sub: 'auth0|1' },
    });
    expect(headers).not.toHaveBeenCalled();
    expect(mockSession).not.toHaveBeenCalled();
  });

  it('answers each caller as themselves within one request, ahead of what the request already read', async () => {
    requestTo('/');
    const cookie = { user: { sub: 'auth0|cookie' } } as any;
    mockSession.mockResolvedValueOnce(cookie);

    await expect(getServerSession()).resolves.toBe(cookie);
    await expect(runAsCaller(caller(1), () => getServerSession())).resolves.toEqual({ user: claims(1) });
    await expect(runAsCaller(caller(2), () => getServerSession())).resolves.toEqual({ user: claims(2) });
    // The cookie's own answer is still the one read at the start of the request.
    await expect(getServerSession()).resolves.toBe(cookie);
    expect(mockSession).toHaveBeenCalledTimes(1);
  });

  it('answers two callers each as themselves, and then reads the cookie again', async () => {
    const ask = (personId: number) =>
      runAsCaller(caller(personId), async () => {
        await new Promise((resolve) => setImmediate(resolve));
        return (await getServerSession())?.user;
      });
    await expect(Promise.all([ask(1), ask(2)])).resolves.toEqual([claims(1), claims(2)]);

    requestTo('/');
    const cookie = { user: { sub: 'auth0|cookie' } } as any;
    mockSession.mockResolvedValueOnce(cookie);
    await expect(getServerSession()).resolves.toBe(cookie);
  });
});

describe('requireServerSession', () => {
  it.each([
    ['/247', '/signin?returnTo=%2F247'],
    ['/247?view=Band&x=1', '/signin?returnTo=%2F247%3Fview%3DBand%26x%3D1'],
    ['/create', '/signin?returnTo=%2Fcreate'],
    ['//evil.example', '/signin'],
    [undefined, '/signin'],
  ])('sends a signed-out visitor of %s to %s', async (path, to) => {
    requestTo(path);
    mockSession.mockResolvedValueOnce(null);
    await expect(requireServerSession()).rejects.toThrow('NEXT_REDIRECT');
    expect(mockRedirect).toHaveBeenCalledWith(to);
  });

  it('returns the session of a signed-in visitor', async () => {
    requestTo('/create');
    const session = { user: { sub: 'auth0|1' } } as any;
    mockSession.mockResolvedValueOnce(session);
    await expect(requireServerSession()).resolves.toBe(session);
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});
