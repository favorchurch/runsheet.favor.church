/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { resetReadAccessForTests, startAccess } from '@/v3/shell/readAccess';
import CreateRunsheetPage from '@/app/create/page';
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

jest.mock('@/components/runsheet/RunsheetManager', () => ({
  RunsheetManager: (props: any) => <div data-testid="runsheet-manager" data-props={JSON.stringify(props)} />,
}));

const mockRequireServerSession = jest.mocked(requireServerSession);
const mockGetRockSession = jest.mocked(getRockSession);
const mockRedirect = jest.mocked(redirect);
const mockNotFound = jest.mocked(notFound);

describe('Page Auth Gates', () => {
  const REDIRECT_SENTINEL = new Error('NEXT_REDIRECT: /api/auth/login?returnTo=%2F');

  const editorSession = {
    personId: 101,
    personIds: [101],
    contact: {
      id: 101,
      fullName: 'Editor User',
      email: 'editor@example.test',
    },
    rolesMap: {
      editor: ['1'],
      viewer: ['1'],
    },
    access: {
      runsheetCampuses: ['MNL'],
    },
  } as any;

  const viewerOnlySession = {
    personId: 102,
    personIds: [102],
    contact: {
      id: 102,
      fullName: 'Viewer User',
      email: 'viewer@example.test',
    },
    rolesMap: {
      viewer: ['1'],
    },
    access: {
      runsheetCampuses: ['MNL'],
    },
  } as any;

  const noAccessSession = {
    personId: 103,
    personIds: [103],
    contact: {
      id: 103,
      fullName: 'No Access User',
      email: 'noaccess@example.test',
    },
    rolesMap: {},
    access: {
      runsheetCampuses: [],
    },
  } as any;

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

  describe('CreateRunsheetPage (/create)', () => {
    it('rejects with redirect sentinel when unauthenticated, and never calls getRockSession', async () => {
      mockRequireServerSession.mockImplementationOnce(() => {
        throw REDIRECT_SENTINEL;
      });
      mockGetRockSession.mockImplementationOnce(() => {
        throw new Error('FORBIDDEN');
      });

      await expect(CreateRunsheetPage()).rejects.toThrow(REDIRECT_SENTINEL);
      expect(mockRequireServerSession).toHaveBeenCalledTimes(1);
      expect(mockGetRockSession).not.toHaveBeenCalled();
    });

    it('calls requireServerSession before getRockSession when authenticated with editor access', async () => {
      mockRequireServerSession.mockResolvedValueOnce({ user: { sub: 'auth0|123' } } as any);
      mockGetRockSession.mockResolvedValueOnce(editorSession);

      const element = await CreateRunsheetPage();
      expect(mockRequireServerSession).toHaveBeenCalledTimes(1);
      expect(mockGetRockSession).toHaveBeenCalledTimes(1);

      const requireOrder = mockRequireServerSession.mock.invocationCallOrder[0];
      const getRockOrder = mockGetRockSession.mock.invocationCallOrder[0];
      expect(requireOrder).toBeLessThan(getRockOrder);

      expect(React.isValidElement(element)).toBe(true);
      expect(mockRedirect).not.toHaveBeenCalled();
    });

    it('redirects to / when authenticated but user is viewer-only (cannot edit)', async () => {
      mockRequireServerSession.mockResolvedValueOnce({ user: { sub: 'auth0|123' } } as any);
      mockGetRockSession.mockResolvedValueOnce(viewerOnlySession);

      await expect(CreateRunsheetPage()).rejects.toThrow('NEXT_REDIRECT: /');
      expect(mockRedirect).toHaveBeenCalledWith('/');
    });

    it('gives the stamp of its read, or that nobody was let in, to the check of the app', async () => {
      const opened = async (session: any) => {
        resetReadAccessForTests();
        mockRequireServerSession.mockResolvedValueOnce({ user: { sub: 'auth0|123' } } as any);
        mockGetRockSession.mockResolvedValueOnce(session);
        render(await CreateRunsheetPage()).unmount();
        return startAccess('someone else').revokedBy;
      };
      expect(await opened(editorSession)).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(await opened(noAccessSession)).toBe('ended');
      resetReadAccessForTests();
    });

    it('renders Access Restricted panel when authenticated but user has no runsheet access', async () => {
      mockRequireServerSession.mockResolvedValueOnce({ user: { sub: 'auth0|123' } } as any);
      mockGetRockSession.mockResolvedValueOnce(noAccessSession);

      const element = await CreateRunsheetPage();
      expect(mockRedirect).not.toHaveBeenCalled();
      render(element);
      expect(screen.getByRole('heading', { name: 'Access Restricted' })).toBeInTheDocument();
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
