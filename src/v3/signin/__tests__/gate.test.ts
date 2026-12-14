import { getServerSession } from '@/auth0-hooks/server/getServerSession';
import { resolvePageUser } from '@/components/auth/resolvePageUser';
import { logAccessDenial } from '@/lib/accessDiagnostics';
import { redirect } from 'next/navigation';
import { requireV3User, resolveV3Gate } from '../gate';

jest.mock('@/auth0-hooks/server/getServerSession', () => ({ getServerSession: jest.fn() }));
jest.mock('@/components/auth/resolvePageUser', () => ({ resolvePageUser: jest.fn() }));
jest.mock('@/lib/accessDiagnostics', () => ({ logAccessDenial: jest.fn() }));
jest.mock('next/navigation', () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT: ${url}`);
  }),
}));
const mockRedirect = jest.mocked(redirect);

const mockSession = jest.mocked(getServerSession);
const mockResolve = jest.mocked(resolvePageUser);
const mockLog = jest.mocked(logAccessDenial);

const SESSION = { user: { sub: 'auth0|1', email: 'auth0@example.test' } } as any;

beforeEach(() => {
  jest.resetAllMocks();
  mockRedirect.mockImplementation((url: string) => {
    throw new Error(`NEXT_REDIRECT: ${url}`);
  });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('resolveV3Gate', () => {
  it('is signedOut without a session, and never asks Rock', async () => {
    mockSession.mockResolvedValueOnce(null);
    await expect(resolveV3Gate()).resolves.toEqual({ state: 'signedOut' });
    expect(mockResolve).not.toHaveBeenCalled();
  });

  it('is signedOut when the session check itself throws', async () => {
    mockSession.mockRejectedValueOnce(new TypeError('bad cookie'));
    await expect(resolveV3Gate()).resolves.toEqual({ state: 'signedOut' });
    expect(mockResolve).not.toHaveBeenCalled();
  });

  it.each([['editor'], ['viewer'], ['growEditor'], ['growViewer'], ['rosteredViewer']])(
    'lets in a person holding the %s role',
    async (role) => {
      const user = { ...SESSION.user, rolesMap: { [role]: ['1'] } };
      mockSession.mockResolvedValueOnce(SESSION);
      mockResolve.mockResolvedValueOnce(user);
      await expect(resolveV3Gate()).resolves.toEqual({ state: 'allowed', user });
      expect(mockResolve).toHaveBeenCalledWith(SESSION.user);
      expect(mockLog).not.toHaveBeenCalled();
    },
  );

  it('lets in a Ministry Team volunteer with no runsheet role (Home and Roster replace the volunteer landing)', async () => {
    const user = { ...SESSION.user, rolesMap: {}, isMinistryTeamVolunteer: true };
    mockSession.mockResolvedValueOnce(SESSION);
    mockResolve.mockResolvedValueOnce(user);
    await expect(resolveV3Gate()).resolves.toEqual({ state: 'allowed', user });
  });

  it('reports failed when Rock could not resolve access, with the email, and logs the denial', async () => {
    const user = { ...SESSION.user, accessResolutionFailed: true };
    mockSession.mockResolvedValueOnce(SESSION);
    mockResolve.mockResolvedValueOnce(user);
    await expect(resolveV3Gate()).resolves.toEqual({ state: 'failed', email: 'auth0@example.test' });
    expect(mockLog).toHaveBeenCalledWith(user, 'resolution-failed');
  });

  it('reports ineligible for a person on no team, preferring the Rock contact email when Auth0 has none', async () => {
    const user = { sub: 'auth0|2', rolesMap: {}, contact: { id: 2, email: 'rock@example.test' } };
    mockSession.mockResolvedValueOnce(SESSION);
    mockResolve.mockResolvedValueOnce(user as any);
    await expect(resolveV3Gate()).resolves.toEqual({ state: 'ineligible', email: 'rock@example.test' });
    expect(mockLog).toHaveBeenCalledWith(user, 'ineligible');
  });

  it('never lets in a failed lookup, even for a Ministry Team volunteer', async () => {
    mockSession.mockResolvedValueOnce(SESSION);
    mockResolve.mockResolvedValueOnce({ ...SESSION.user, isMinistryTeamVolunteer: true, rosterLookupFailed: true });
    await expect(resolveV3Gate()).resolves.toMatchObject({ state: 'failed' });
  });
});

describe('requireV3User (per-page re-check)', () => {
  it('returns the allowed user without redirecting', async () => {
    const user = { ...SESSION.user, rolesMap: { viewer: ['1'] } };
    mockSession.mockResolvedValueOnce(SESSION);
    mockResolve.mockResolvedValueOnce(user);
    await expect(requireV3User('/services/42')).resolves.toBe(user);
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it('sends a signed-out visitor to /signin with the return path', async () => {
    mockSession.mockResolvedValueOnce(null);
    await expect(requireV3User('/services/42')).rejects.toThrow('NEXT_REDIRECT: /signin?returnTo=%2Fservices%2F42');
  });

  it.each([
    ['ineligible', { rolesMap: {} }],
    ['failed', { accessResolutionFailed: true }],
  ])('sends a %s person to /signin instead of the page', async (_state, extra) => {
    mockSession.mockResolvedValueOnce(SESSION);
    mockResolve.mockResolvedValueOnce({ ...SESSION.user, ...extra });
    await expect(requireV3User('/roster')).rejects.toThrow('NEXT_REDIRECT: /signin?returnTo=%2Froster');
  });

  it('never redirects to an off-site return path', async () => {
    mockSession.mockResolvedValueOnce(null);
    await expect(requireV3User('//evil.example')).rejects.toThrow('NEXT_REDIRECT: /signin');
    expect(mockRedirect).toHaveBeenCalledWith('/signin');
  });
});
