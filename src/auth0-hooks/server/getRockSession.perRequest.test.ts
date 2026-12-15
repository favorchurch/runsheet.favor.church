import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getSession } from '@auth0/nextjs-auth0';
import { rockResolveAccess } from '@/server-actions/internal/rockResolveAccess';
import { getSessionCache, setSessionCache } from '@/server-actions/sessionCache';
import { getRockSession } from './getRockSession';
import { getServerSession } from './getServerSession';

// Jest has no React render scope, so React's real `cache()` is a pass-through
// here. This stand-in memoizes like a request scope does and can be reset to
// start the "next request".
// The registry lives on globalThis because jest.mock factories run before this
// file's own top-level consts are initialised.
function startNewRequest() {
  ((globalThis as any).mockRequestScopeResets ?? []).forEach((reset: () => void) => reset());
}
jest.mock('react', () => ({
  ...(jest.requireActual('react') as object),
  cache: (fn: (...args: unknown[]) => unknown) => {
    let memo: { value: unknown } | undefined;
    ((globalThis as any).mockRequestScopeResets ??= []).push(() => {
      memo = undefined;
    });
    return (...args: unknown[]) => {
      memo ??= { value: fn(...args) };
      return memo.value;
    };
  },
}));

jest.mock('next/headers', () => ({
  headers: jest.fn(async () => new Headers({ host: 'runsheet.test', 'x-invoke-path': '/runsheet' })),
}));
jest.mock('next/navigation', () => ({ redirect: jest.fn() }));
jest.mock('@auth0/nextjs-auth0', () => ({ getSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockResolveAccess', () => ({
  CloudflareBlockError: class CloudflareBlockError extends Error {},
  NoAccessError: class NoAccessError extends Error {},
  NoRockPersonError: class NoRockPersonError extends Error {},
  rockResolveAccess: jest.fn(),
}));
jest.mock('@/server-actions/sessionCache', () => ({
  clearSessionCache: jest.fn(),
  getSessionCache: jest.fn(),
  setSessionCache: jest.fn(),
}));

const mockGetSession = jest.mocked(getSession);
const mockRockResolveAccess = jest.mocked(rockResolveAccess);

function resolvedFor(id: number) {
  return {
    contact: { id },
    rolesMap: { editor: ['editor-1'] },
    access: {
      campusIds: [],
      connectLeaderGroupIds: [],
      regionalLeaderSections: [],
      clusterHeadSections: [],
      departmentHeadSections: [],
      runsheetCampuses: [],
    },
  };
}

function signedInAs(personId: number) {
  mockGetSession.mockResolvedValue({
    user: {
      'https://auth.favor.church/rock_person_found': true,
      'https://auth.favor.church/rock_person_id': personId,
    },
  } as never);
  mockRockResolveAccess.mockImplementation((async () => resolvedFor(personId)) as never);
}

describe('getRockSession per-request memo', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    startNewRequest();
    jest.mocked(getSessionCache).mockResolvedValue(undefined);
    jest.mocked(setSessionCache).mockResolvedValue(undefined);
  });

  it('makes one Auth0 read and one Rock resolve when the layout gate and the page gate both call it', async () => {
    signedInAs(101);

    const layoutGate = await getRockSession();
    const pageGate = await getRockSession();

    expect(pageGate).toBe(layoutGate);
    expect(layoutGate.personId).toBe(101);
    expect(mockRockResolveAccess).toHaveBeenCalledTimes(1);
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });

  it('shares one in-flight resolve between callers that start together', async () => {
    signedInAs(101);

    await Promise.all([getRockSession(), getRockSession(), getServerSession()]);

    expect(mockRockResolveAccess).toHaveBeenCalledTimes(1);
    expect(mockGetSession).toHaveBeenCalledTimes(1);
  });

  it('never carries a session into the next request or another person', async () => {
    signedInAs(101);
    const first = await getRockSession();

    startNewRequest();
    signedInAs(202);
    const second = await getRockSession();

    expect(first.personId).toBe(101);
    expect(second.personId).toBe(202);
    expect(mockRockResolveAccess).toHaveBeenCalledTimes(2);
    expect(mockGetSession).toHaveBeenCalledTimes(2);
  });

  it('does not retry Rock inside a request after a failed resolve, and retries on the next request', async () => {
    signedInAs(101);
    mockRockResolveAccess.mockRejectedValueOnce(new Error('rock unavailable'));

    await expect(getRockSession()).rejects.toThrow('rock unavailable');
    await expect(getRockSession()).rejects.toThrow('rock unavailable');
    expect(mockRockResolveAccess).toHaveBeenCalledTimes(1);

    startNewRequest();
    await expect(getRockSession()).resolves.toMatchObject({ personId: 101 });
    expect(mockRockResolveAccess).toHaveBeenCalledTimes(2);
  });
});
