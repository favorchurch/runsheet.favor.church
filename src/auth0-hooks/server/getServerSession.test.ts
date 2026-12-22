import { getSession } from '@auth0/nextjs-auth0';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { REQUEST_PATH_HEADER } from '@/v3/signin/returnTo';
import { requireServerSession } from './getServerSession';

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

beforeEach(() => jest.clearAllMocks());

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
