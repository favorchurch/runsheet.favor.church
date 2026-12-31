import CreateRedirect from '@/app/create/page';
import DirectRunsheetPage from '@/app/legacy-link/[channelId]/page';
import { requireServerSession } from '@/auth0-hooks/server/getServerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { notFound, redirect } from 'next/navigation';

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  redirect: jest.fn((url: string) => {
    const error = new Error(`NEXT_REDIRECT: ${url}`);
    (error as any).digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw error;
  }),
}));

jest.mock('@/auth0-hooks/server/getServerSession', () => ({
  requireServerSession: jest.fn(),
}));

jest.mock('@/auth0-hooks/server/getRockSession', () => ({
  getRockSession: jest.fn(),
}));

const mockRequireServerSession = jest.mocked(requireServerSession);
const mockGetRockSession = jest.mocked(getRockSession);
const mockRedirect = jest.mocked(redirect);
const mockNotFound = jest.mocked(notFound);

describe('Page Auth Gates', () => {
  const REDIRECT_SENTINEL = new Error('NEXT_REDIRECT: /api/auth/login?returnTo=%2F');

  beforeEach(() => {
    jest.resetAllMocks();
    mockRedirect.mockImplementation((url: string) => {
      const error = new Error(`NEXT_REDIRECT: ${url}`);
      (error as any).digest = `NEXT_REDIRECT;replace;${url};307;`;
      throw error;
    });
    mockNotFound.mockImplementation(() => {
      throw new Error('NEXT_NOT_FOUND');
    });
  });

  describe('CreateRedirect (/create)', () => {
    it('asks a signed-out visitor to sign in first', async () => {
      mockRequireServerSession.mockImplementationOnce(() => {
        throw REDIRECT_SENTINEL;
      });
      await expect(CreateRedirect()).rejects.toThrow(REDIRECT_SENTINEL);
      expect(mockRedirect).not.toHaveBeenCalled();
    });

    it('sends an old bookmark to the New service sheet, where access is enforced', async () => {
      mockRequireServerSession.mockResolvedValueOnce({ user: { sub: 'auth0|123' } } as any);
      await expect(CreateRedirect()).rejects.toThrow('NEXT_REDIRECT: /services?new=1');
      expect(mockGetRockSession).not.toHaveBeenCalled();
    });
  });

  describe('DirectRunsheetPage (/[channelId])', () => {
    const pageParams = (channelId = '42') => ({ params: Promise.resolve({ channelId }) });

    it('rejects with the login redirect sentinel when unauthenticated, before any /services redirect', async () => {
      mockRequireServerSession.mockImplementationOnce(() => {
        throw REDIRECT_SENTINEL;
      });

      await expect(DirectRunsheetPage(pageParams())).rejects.toThrow(REDIRECT_SENTINEL);
      expect(mockRequireServerSession).toHaveBeenCalledTimes(1);
      expect(mockRedirect).not.toHaveBeenCalled();
      expect(mockGetRockSession).not.toHaveBeenCalled();
    });

    it('redirects a signed-in visitor to /services/[channelId], where access is enforced', async () => {
      mockRequireServerSession.mockResolvedValueOnce({ user: { sub: 'auth0|123' } } as any);

      await expect(DirectRunsheetPage(pageParams())).rejects.toThrow('NEXT_REDIRECT: /services/42');
      expect(mockRequireServerSession).toHaveBeenCalledTimes(1);
      expect(mockRedirect).toHaveBeenCalledWith('/services/42');
      expect(mockRequireServerSession.mock.invocationCallOrder[0]).toBeLessThan(
        mockRedirect.mock.invocationCallOrder[0],
      );
    });

    it('keeps the legacy link query on the redirect', async () => {
      mockRequireServerSession.mockResolvedValueOnce({ user: { sub: 'auth0|123' } } as any);
      await expect(
        DirectRunsheetPage({
          params: Promise.resolve({ channelId: '42' }),
          searchParams: Promise.resolve({ view: 'Band', a: ['1', '2'] }),
        }),
      ).rejects.toThrow('NEXT_REDIRECT: /services/42?view=Band&a=1&a=2');
    });

    it.each(['1', '999999999', '1000000000', '2147483647'])('redirects the boundary channel id %p', async (id) => {
      mockRequireServerSession.mockResolvedValueOnce({ user: { sub: 'auth0|123' } } as any);
      await expect(DirectRunsheetPage(pageParams(id))).rejects.toThrow(`NEXT_REDIRECT: /services/${id}`);
    });

    it.each(['abc', '0', '042', '42abc', '-1', '1.5', '', '2147483648', '9999999999', '12345678901'])('answers notFound for the non-channel id %p without a session lookup', async (id) => {
      await expect(DirectRunsheetPage(pageParams(id))).rejects.toThrow('NEXT_NOT_FOUND');
      expect(mockNotFound).toHaveBeenCalledTimes(1);
      expect(mockRequireServerSession).not.toHaveBeenCalled();
      expect(mockRedirect).not.toHaveBeenCalled();
    });
  });
});
