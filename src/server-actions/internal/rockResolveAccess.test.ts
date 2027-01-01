import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { CloudflareBlockError, rockResolveAccess } from './rockResolveAccess';
import { canEditRunsheetChannel, runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import { readRockObjectCache, writeRockObjectCache } from './rockObjectCache';
import { fetchKidsScheduleIds } from '@/server-actions/internal/rockKidsSchedules';

jest.mock('./rockObjectCache', () => ({
  readRockObjectCache: jest.fn(async () => ({ hit: false })),
  writeRockObjectCache: jest.fn(async () => undefined),
}));
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({
  assertAuthenticated: jest.fn(async () => undefined),
}));
jest.mock('@/server-actions/internal/rockKidsSchedules', () => ({
  fetchKidsScheduleIds: jest.fn(async () => new Set<number>()),
}));

const mockReadRockObjectCache = jest.mocked(readRockObjectCache);
const mockWriteRockObjectCache = jest.mocked(writeRockObjectCache);
const mockFetchKidsScheduleIds = jest.mocked(fetchKidsScheduleIds);

function rockResponse(value: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    text: async () => JSON.stringify(value),
  } as Response;
}

/** The group ids of the read that asks which groups are active, or nothing for any other request. */
function activeGroupsAsked(input: unknown): number[] | undefined {
  const url = new URL(String(input));
  if (!url.pathname.endsWith('/Groups') || url.searchParams.get('$select') !== 'Id,IsActive') return undefined;
  return [...(url.searchParams.get('$filter') ?? '').matchAll(/\bId eq (\d+)/g)].map(([, id]) => Number(id));
}

/** The test's own Rock, in which every group is active. It still sees each request, and its failures stand. */
function withActiveGroups(rock: typeof fetch): typeof fetch {
  return async (input, init) => {
    const answer = await rock(input, init);
    const asked = activeGroupsAsked(input);
    return asked && answer.ok ? rockResponse(asked.map((Id) => ({ Id, IsActive: true }))) : answer;
  };
}

function responseFor(path: string, url: URL): unknown {
  if (path === '/People') {
    return [{ Id: 101, FirstName: 'Test', LastName: 'Editor', Email: 'editor@example.com', PrimaryCampusId: 1 }];
  }
  if (path === '/GroupMembers') {
    expect(url.searchParams.get('$filter')).toContain('IsArchived eq false');
    return [
      { Id: 1, GroupId: 32879, GroupRoleId: 1, GroupTypeId: 1, GroupMemberStatus: '1' },
      { Id: 2, GroupId: 19109, GroupRoleId: 19, GroupTypeId: 23, GroupMemberStatus: '1' },
    ];
  }
  if (path === '/Groups' && url.searchParams.get('$filter') === 'GroupTypeId eq 1') {
    return [{ Id: 32879, GroupTypeId: 1, Name: 'GLB | Dashboard Creator', ParentGroupId: null }];
  }
  if (path === '/Groups' && url.searchParams.get('$filter') === 'GroupTypeId eq 23') {
    return [
      { Id: 57, GroupTypeId: 23, Name: 'MNL', ParentGroupId: null },
      { Id: 19109, GroupTypeId: 23, Name: 'MNL Events Team', ParentGroupId: 57 },
    ];
  }
  if (path === '/GroupTypeRoles') {
    return [{ Id: 19, IsLeader: false }];
  }
  return [];
}

describe('rockResolveAccess', () => {
  const mockFetch = jest.fn<typeof fetch>();

  beforeEach(() => {
    jest.clearAllMocks();
    mockReadRockObjectCache.mockResolvedValue({ hit: false });
    mockFetchKidsScheduleIds.mockResolvedValue(new Set<number>());
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      return rockResponse(responseFor(url.pathname.replace(/^\/api/, ''), url));
    });
    global.fetch = withActiveGroups(mockFetch);
  });

  it.each(['', 'not json', 'null', '{}', '"text"'].flatMap((body) =>
    ['/People', '/GroupMembers', '/PersonAlias'].map((path) => [body, path]),
  ))(
    'treats invalid Rock list %j from %s as a failed read',
    async (body, path) => {
      mockWriteRockObjectCache.mockClear();
      mockFetch.mockImplementation(async (input) => {
        const url = new URL(String(input));
        const current = url.pathname.replace(/^\/api/, '');
        if (current === path) return new Response(body);
        return rockResponse(responseFor(current, url));
      });
      if (path === '/PersonAlias') {
        const result = await rockResolveAccess([101]);
        expect(result.rosterLookupFailed).toBe(true);
      } else {
        await expect(rockResolveAccess([101])).rejects.toThrow(`Rock API returned an invalid list for ${path}`);
      }
      expect(mockWriteRockObjectCache.mock.calls.some(([written]) => written === path)).toBe(false);
    },
  );

  it('drops a secondary person with an unreadable response', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People' && url.searchParams.get('$filter')?.includes('Id eq 102')) return new Response('null');
      return rockResponse(responseFor(path, url));
    });
    const result = await rockResolveAccess([101, 102]);
    expect(result.partial).toBe(true);
    expect(result.contact.id).toBe(101);
    const membershipFilters = mockFetch.mock.calls
      .map(([input]) => new URL(String(input)))
      .filter((url) => url.pathname.endsWith('/GroupMembers'))
      .map((url) => url.searchParams.get('$filter'));
    expect(membershipFilters.some((filter) => filter?.includes('PersonId eq 102'))).toBe(false);
  });

  it('uses fixed leader roles when the role response is unreadable', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/GroupTypeRoles') return new Response('null');
      if (path === '/GroupMembers') return rockResponse([{ Id: 1, GroupId: 19109, GroupRoleId: 20, GroupTypeId: 23 }]);
      if (path === '/Groups' && url.searchParams.get('$filter') === 'GroupTypeId eq 23') return rockResponse([{ Id: 57, GroupTypeId: 23, Name: 'MNL', ParentGroupId: null }, { Id: 19109, GroupTypeId: 23, Name: 'MNL Production', ParentGroupId: 57 }]);
      return rockResponse(responseFor(path, url));
    });
    const result = await rockResolveAccess([101]);
    expect(result.access.teamRunsheetCampuses).toContain('MNL');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('GroupTypeRole.IsLeader lookup failed'), expect.any(Error));
    warn.mockRestore();
  });

  it('keeps an empty person list denied and empty memberships without roles', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People') return rockResponse([]);
      return rockResponse(responseFor(path, url));
    });
    const denied = await rockResolveAccess([101]);
    expect(denied.contact.id).toBe(0);
    expect(denied.rolesMap).toEqual({});

    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/GroupMembers') return rockResponse([]);
      return rockResponse(responseFor(path, url));
    });
    const noTeams = await rockResolveAccess([101]);
    expect(noTeams.rolesMap).toEqual({});
    mockFetch.mockImplementation(async () => new Response('null'));
    await expect(rockResolveAccess([101])).rejects.toThrow('invalid list for /People');
  });

  it('retries a stored invalid person answer without Next cache and uses the fresh list', async () => {
    let peopleReads = 0;
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People' && peopleReads++ === 0) return new Response('null');
      return rockResponse(responseFor(path, url));
    });
    expect((await rockResolveAccess([101])).contact.id).toBe(101);
    const calls = mockFetch.mock.calls.filter(([input]) => new URL(String(input)).pathname.endsWith('/People'));
    expect(calls).toHaveLength(2);
    expect(calls[0][1]?.next).toBeDefined();
    expect(calls[1][1]?.cache).toBe('no-store');
    expect(calls[1][1]?.next).toBeUndefined();
    expect(calls[1][1]?.signal).not.toBe(calls[0][1]?.signal);
    expect(mockWriteRockObjectCache).toHaveBeenCalledWith('/People', 'GET', expect.anything(), expect.any(Array));
  });

  it('retries invalid stored answers on later reads and never caches them', async () => {
    mockFetch.mockImplementation(async () => new Response('null'));
    for (let i = 0; i < 2; i++) await expect(rockResolveAccess([101])).rejects.toThrow('invalid list for /People');
    expect(mockFetch).toHaveBeenCalledTimes(4);
    expect(mockFetch.mock.calls[3][1]?.cache).toBe('no-store');
    expect(mockWriteRockObjectCache).not.toHaveBeenCalled();
  });

  it('does not retry an invalid fresh read and propagates a retry HTTP error', async () => {
    mockFetch.mockImplementation(async () => new Response('null'));
    await expect(rockResolveAccess([101], undefined, { noCache: true })).rejects.toThrow('invalid list');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    mockFetch.mockReset();
    mockFetch.mockResolvedValueOnce(new Response('null')).mockResolvedValueOnce(new Response('error', { status: 500 }));
    await expect(rockResolveAccess([101])).rejects.toThrow('Rock API error 500');
  });

  it('does not retry a cacheable list read after an HTTP error', async () => {
    mockFetch.mockImplementation(async () => new Response('error', { status: 500 }));
    await expect(rockResolveAccess([101])).rejects.toThrow('Rock API error 500');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][1]?.next).toBeDefined();
  });

  it('reads Rock again when a cached list is invalid', async () => {
    mockReadRockObjectCache.mockResolvedValue({ hit: true, value: { invalid: true } });
    const result = await rockResolveAccess([101]);
    expect(result.contact.id).toBe(101);
    expect(mockFetch).toHaveBeenCalled();
  });

  it('reads everything about the person from Rock itself when asked to, and only shared lists from the cache', async () => {
    mockReadRockObjectCache.mockResolvedValue({ hit: false });
    await rockResolveAccess([101], undefined, { noCache: true });
    const cached = mockFetch.mock.calls
      .filter(([, init]) => init?.cache !== 'no-store')
      .map(([input]) => new URL(String(input)).pathname.replace(/^\/api/, ''));
    expect(cached.length).toBeGreaterThan(0);
    for (const path of cached) expect(['/Groups', '/GroupTypeRoles', '/Schedules', '/Categories']).toContain(path);
    expect(mockReadRockObjectCache.mock.calls.map(([path]) => path)).toEqual(expect.not.arrayContaining(['/People', '/GroupMembers', '/PersonAlias']));
  });

  it('resolves GroupType 1 global roles and gives them all-campus scope', async () => {
    const result = await rockResolveAccess([101]);
    // 19109 is the MNL Events Team: every member edits its campus (Rico, 2026-12-20).
    expect(result.rolesMap.editor).toEqual(['32879', '19109']);
    expect(result.rolesMap.viewer).toEqual(['32879', '19109']);
    expect(result.access.runsheetCampuses).toEqual(['ALL', 'MNL']);
    expect(mockWriteRockObjectCache).toHaveBeenCalled();
  });

  it('returns denied access for a missing Rock person and zero memberships', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.replace(/^\/api/, '') === '/People') return rockResponse([]);
      return rockResponse([]);
    });

    const result = await rockResolveAccess([0]);

    expect(result.contact.id).toBe(0);
    expect(result.rolesMap).toEqual({});
    expect(result.access.runsheetCampuses).toEqual([]);
  });

  it('returns denied access for a Rock person with zero active memberships', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People') {
        return rockResponse([{ Id: 202, FirstName: 'No', LastName: 'Memberships', PrimaryCampusId: 1 }]);
      }
      if (path === '/GroupMembers') return rockResponse([]);
      return rockResponse([]);
    });

    const result = await rockResolveAccess([202]);

    expect(result.contact.id).toBe(202);
    expect(result.rolesMap).toEqual({});
    expect(result.access.runsheetCampuses).toEqual([]);
  });

  it('keeps id-based global grants when the membership type is not GroupType 1', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People') return rockResponse([{ Id: 303, FirstName: 'Global', LastName: 'Grant' }]);
      if (path === '/GroupMembers') {
        return rockResponse([{ Id: 3, GroupId: 4, GroupRoleId: 1, GroupTypeId: 99, GroupMemberStatus: '1' }]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([303]);

    expect(result.rolesMap.editor).toEqual(['4']);
    expect(result.access.runsheetCampuses).toEqual(['ALL']);
  });

  it('uses the declared campus root when Rock omits that root from fetched groups', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People') return rockResponse([{ Id: 304, FirstName: 'Root', LastName: 'Missing' }]);
      if (path === '/GroupMembers') {
        return rockResponse([{ Id: 4, GroupId: 7002, GroupRoleId: 1, GroupTypeId: 28, GroupMemberStatus: '1' }]);
      }
      if (path === '/Groups' && url.searchParams.get('$filter') === 'GroupTypeId eq 28') {
        return rockResponse([{ Id: 7002, GroupTypeId: 28, Name: 'MNL Staff', ParentGroupId: 32893 }]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([304]);

    expect(result.rolesMap.editor).toEqual(['7002']);
    expect(result.access.runsheetCampuses).toEqual(['MNL']);
  });

  it.each([
    ['the Global data campus', 5],
    ['no primary campus', null],
  ])('sets the staff campus as home for MNL staff with %s', async (_label, primaryCampusId) => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People') return rockResponse([{ Id: 305, FirstName: 'Glb', LastName: 'Staff', PrimaryCampusId: primaryCampusId }]);
      if (path === '/GroupMembers') {
        return rockResponse([{ Id: 5, GroupId: 32894, GroupRoleId: 1, GroupTypeId: 28, GroupMemberStatus: '1' }]);
      }
      if (path === '/Groups' && url.searchParams.get('$filter') === 'GroupTypeId eq 28') {
        return rockResponse([{ Id: 32894, GroupTypeId: 28, Name: 'MNL Staff', ParentGroupId: 32893 }]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([305]);

    expect(result.access.runsheetEditCampuses).toEqual(['MNL']);
    expect(result.access.staffHomeCampus).toBe('MNL');
  });

  it('never takes the staff home campus from a household member who shares the login email', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') || '';
      if (path === '/People' && filter.includes('Id eq 601')) {
        return rockResponse([{ Id: 601, FirstName: 'Not', LastName: 'Staff', PrimaryCampusId: 5 }]);
      }
      if (path === '/People' && filter.includes('Id eq 602')) {
        return rockResponse([{ Id: 602, FirstName: 'Mnl', LastName: 'Staff', PrimaryCampusId: 1 }]);
      }
      if (path === '/GroupMembers' && filter.includes('PersonId eq 601')) return rockResponse([]);
      if (path === '/GroupMembers' && filter.includes('PersonId eq 602')) {
        return rockResponse([{ Id: 7, GroupId: 32894, GroupRoleId: 1, GroupTypeId: 28, GroupMemberStatus: '1' }]);
      }
      if (path === '/Groups' && filter === 'GroupTypeId eq 28') {
        return rockResponse([{ Id: 32894, GroupTypeId: 28, Name: 'MNL Staff', ParentGroupId: 32893 }]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([601, 602]);

    expect(result.access.staffHomeCampus).toBeUndefined();
    expect(runsheetHomeCampus(result)).toBeNull();
    expect(canEditRunsheetChannel(result, 'MNL Crowne // December 27, 2026 // 3PM', [])).toBe(false);
  });

  it('sets no staff home campus when the primary campus is a runsheet campus', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People') return rockResponse([{ Id: 306, FirstName: 'Bne', LastName: 'Home', PrimaryCampusId: 2 }]);
      if (path === '/GroupMembers') {
        return rockResponse([{ Id: 6, GroupId: 32894, GroupRoleId: 1, GroupTypeId: 28, GroupMemberStatus: '1' }]);
      }
      if (path === '/Groups' && url.searchParams.get('$filter') === 'GroupTypeId eq 28') {
        return rockResponse([{ Id: 32894, GroupTypeId: 28, Name: 'MNL Staff', ParentGroupId: 32893 }]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([306]);

    expect(result.access.staffHomeCampus).toBeUndefined();
  });

  it('sets no staff home campus for a Global-campus Events Team member who is not staff', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People') return rockResponse([{ Id: 307, FirstName: 'Ev', LastName: 'Member', PrimaryCampusId: 5 }]);
      return rockResponse(responseFor(path, url));
    });

    const result = await rockResolveAccess([307]);

    expect(result.access.staffHomeCampus).toBeUndefined();
  });

  it('falls back when GroupType 23 returns an empty leader-role set', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      mockFetch.mockImplementation(async (input) => {
        const url = new URL(String(input));
        const path = url.pathname.replace(/^\/api/, '');
        if (path === '/People') return rockResponse([{ Id: 305, FirstName: 'Fallback', LastName: 'Leader' }]);
        if (path === '/GroupMembers') {
          return rockResponse([{ Id: 5, GroupId: 19109, GroupRoleId: 69, GroupTypeId: 23, GroupMemberStatus: '1' }]);
        }
        if (path === '/Groups' && url.searchParams.get('$filter') === 'GroupTypeId eq 23') {
          return rockResponse([{ Id: 19109, GroupTypeId: 23, Name: 'MNL Events Team', ParentGroupId: 57 }]);
        }
        if (path === '/GroupTypeRoles') return rockResponse([]);
        return rockResponse([]);
      });

      const result = await rockResolveAccess([305]);

      // An Events Team member edits whatever the leader-role lookup returns.
      expect(result.rolesMap.editor).toEqual(['19109']);
      expect(result.rolesMap.viewer).toEqual(['19109']);
      expect(result.access.runsheetCampuses).toEqual(['MNL']);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('GroupTypeRole.IsLeader lookup failed'),
        expect.any(Error),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('unions a second id\'s roles into the result (done-criteria 1)', async () => {
    function filterOf(url: URL): string {
      return url.searchParams.get('$filter') || '';
    }

    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = filterOf(url);

      if (path === '/People') {
        if (filter.includes('Id eq 501')) return rockResponse([{ Id: 501, FirstName: 'Primary', LastName: 'Person' }]);
        if (filter.includes('Id eq 502')) return rockResponse([{ Id: 502, FirstName: 'Secondary', LastName: 'Person' }]);
        return rockResponse([]);
      }
      if (path === '/GroupMembers') {
        if (filter.includes('PersonId eq 501')) {
          return rockResponse([{ Id: 1, GroupId: 32879, GroupRoleId: 1, GroupTypeId: 1, GroupMemberStatus: '1' }]);
        }
        if (filter.includes('PersonId eq 502')) {
          return rockResponse([{ Id: 2, GroupId: 19109, GroupRoleId: 19, GroupTypeId: 23, GroupMemberStatus: '1' }]);
        }
        return rockResponse([]);
      }
      if (path === '/Groups' && filter === 'GroupTypeId eq 1') {
        return rockResponse([{ Id: 32879, GroupTypeId: 1, Name: 'GLB | Dashboard Creator', ParentGroupId: null }]);
      }
      if (path === '/Groups' && filter === 'GroupTypeId eq 23') {
        return rockResponse([{ Id: 19109, GroupTypeId: 23, Name: 'MNL Events Team', ParentGroupId: 57 }]);
      }
      if (path === '/GroupTypeRoles') return rockResponse([{ Id: 19, IsLeader: false }]);
      return rockResponse([]);
    });

    const soloResult = await rockResolveAccess([501]);
    expect(soloResult.rolesMap.editor).toEqual(['32879']);
    expect(soloResult.rolesMap.viewer).toEqual(['32879']);
    expect(soloResult.access.runsheetCampuses).toEqual(['ALL']);

    const unionResult = await rockResolveAccess([501, 502]);
    expect(unionResult.rolesMap.editor).toEqual(['32879', '19109']);
    expect(unionResult.rolesMap.viewer).toEqual(['32879', '19109']);
    expect(unionResult.access.runsheetCampuses).toEqual(['ALL', 'MNL']);
    expect(unionResult.partial).toBeUndefined();
  });

  it('resolves identity from personIds[0] even when a later, numerically-lower id is in the union (done-criteria 2)', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') || '';

      if (path === '/People') {
        if (filter.includes('Id eq 601')) {
          return rockResponse([{ Id: 601, FirstName: 'Primary', LastName: 'Wins', Email: 'primary@example.com' }]);
        }
        if (filter.includes('Id eq 105')) {
          return rockResponse([{ Id: 105, FirstName: 'Lowest', LastName: 'IdPerson' }]);
        }
        return rockResponse([]);
      }
      return rockResponse([]);
    });

    // personIds[0] (601) is the primary even though 105 is numerically lower
    // and appears second — the claim array arrives ascending, not
    // primary-first, and callers are responsible for ordering it.
    const result = await rockResolveAccess([601, 105]);

    expect(result.contact.id).toBe(601);
    expect(result.contact.fullName).toContain('Wins');
    expect(result.contact.email).toBe('primary@example.com');
  });

  it('drops a secondary id that fails the fetchPersonById validity filter, without marking partial (done-criteria 4)', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') || '';

      if (path === '/People') {
        if (filter.includes('Id eq 701')) return rockResponse([{ Id: 701, FirstName: 'Valid', LastName: 'Primary' }]);
        // Id 702: valid response shape, but Rock's own filter (active,
        // not deceased) excludes it — the person is inactive/deceased/merged
        // away. This is a plain not-found, not a fetch failure.
        if (filter.includes('Id eq 702')) return rockResponse([]);
        return rockResponse([]);
      }
      if (path === '/GroupMembers') {
        if (filter.includes('PersonId eq 701')) {
          return rockResponse([{ Id: 1, GroupId: 32879, GroupRoleId: 1, GroupTypeId: 1, GroupMemberStatus: '1' }]);
        }
        // 702 DOES hold a grant. It must never be queried for memberships,
        // because the validity filter dropped it. Returning a real membership
        // here is what makes this test able to fail: if the validity check is
        // ever skipped, 32880 leaks into rolesMap and the assertion below
        // catches it. An empty response here would make the test vacuous.
        if (filter.includes('PersonId eq 702')) {
          return rockResponse([{ Id: 2, GroupId: 32880, GroupRoleId: 1, GroupTypeId: 1, GroupMemberStatus: '1' }]);
        }
        return rockResponse([]);
      }
      // FIXTURE NOTE — load-bearing name: 32880 is not an enumerated global
      // grant id, so it only maps to `editor` because runsheetAccessPolicy
      // matches the literal name 'GLB | Web Developer'. Rename it and this test
      // silently stops being able to detect a leaked secondary. Keep it in sync
      // with src/lib/runsheetAccessPolicy.ts.
      if (path === '/Groups' && filter === 'GroupTypeId eq 1') {
        return rockResponse([
          { Id: 32879, GroupTypeId: 1, Name: 'GLB | Dashboard Creator', ParentGroupId: null },
          { Id: 32880, GroupTypeId: 1, Name: 'GLB | Web Developer', ParentGroupId: null },
        ]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([701, 702]);

    // Only the primary's grant survives; 702's 32880 must be absent.
    expect(result.rolesMap.editor).toEqual(['32879']);
    expect(result.partial).toBeUndefined();
    // And 702's memberships must never have been fetched at all.
    const groupMemberCalls = mockFetch.mock.calls
      .map(([input]) => String(input))
      .filter((url) => url.includes('/GroupMembers'));
    expect(groupMemberCalls.some((url) => decodeURIComponent(url).includes('PersonId eq 702'))).toBe(false);
  });

  it('propagates a primary-id fetch failure, including CloudflareBlockError (done-criteria 5)', async () => {
    mockFetch.mockImplementation(async () => {
      return {
        ok: false,
        status: 403,
        headers: new Headers({ server: 'cloudflare' }),
        text: async () => 'Just a moment...',
      } as Response;
    });

    await expect(rockResolveAccess([801, 802])).rejects.toBeInstanceOf(CloudflareBlockError);
  });

  // The test above fails EVERY fetch, so on its own it cannot tell "the primary
  // error propagates" apart from "any error propagates". This one fails only the
  // SECONDARY, and requires the call to succeed — so the pair pins the asymmetry.
  it('does not propagate a secondary-id validity failure; drops the id and marks the result partial', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') || '';

      if (path === '/People' && filter.includes('Id eq 901')) {
        return rockResponse([{ Id: 901, FirstName: 'Valid', LastName: 'Primary' }]);
      }
      // Only the secondary's validity fetch is Cloudflare-blocked.
      if (path === '/People' && filter.includes('Id eq 902')) {
        return {
          ok: false,
          status: 403,
          headers: new Headers({ server: 'cloudflare' }),
          text: async () => 'Just a moment...',
        } as Response;
      }
      if (path === '/GroupMembers' && filter.includes('PersonId eq 901')) {
        return rockResponse([{ Id: 1, GroupId: 32879, GroupRoleId: 1, GroupTypeId: 1, GroupMemberStatus: '1' }]);
      }
      if (path === '/Groups' && filter === 'GroupTypeId eq 1') {
        return rockResponse([{ Id: 32879, GroupTypeId: 1, Name: 'GLB | Dashboard Creator', ParentGroupId: null }]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([901, 902]);

    expect(result.partial).toBe(true);
    expect(result.contact.id).toBe(901);
    expect(result.rolesMap.editor).toEqual(['32879']);
  });

  it('does not propagate a secondary-id membership failure; drops the id and marks the result partial', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') || '';

      if (path === '/People' && filter.includes('Id eq 901')) {
        return rockResponse([{ Id: 901, FirstName: 'Valid', LastName: 'Primary' }]);
      }
      if (path === '/People' && filter.includes('Id eq 902')) {
        return rockResponse([{ Id: 902, FirstName: 'Valid', LastName: 'Household' }]);
      }
      if (path === '/GroupMembers' && filter.includes('PersonId eq 901')) {
        return rockResponse([{ Id: 1, GroupId: 32879, GroupRoleId: 1, GroupTypeId: 1, GroupMemberStatus: '1' }]);
      }
      // The secondary passed validity, then its membership query fails. This
      // must NOT deny the signed-in primary user their session.
      if (path === '/GroupMembers' && filter.includes('PersonId eq 902')) {
        return {
          ok: false,
          status: 403,
          headers: new Headers({ server: 'cloudflare' }),
          text: async () => 'Just a moment...',
        } as Response;
      }
      if (path === '/Groups' && filter === 'GroupTypeId eq 1') {
        return rockResponse([{ Id: 32879, GroupTypeId: 1, Name: 'GLB | Dashboard Creator', ParentGroupId: null }]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([901, 902]);

    expect(result.partial).toBe(true);
    expect(result.contact.id).toBe(901);
    expect(result.rolesMap.editor).toEqual(['32879']);
  });

  // Identity must stay the primary id. When the primary fails validity and the
  // email fallback lands on a DIFFERENT household member, the union must not be
  // applied on top of that stranger's profile.
  it('does not union secondaries when the primary fails validity and the email fallback resolves someone else', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') || '';

      // Primary 911 fails its validity filter (inactive/deceased/merged away).
      if (path === '/People' && filter.includes('Id eq 911')) return rockResponse([]);
      // Secondary 912 PASSES validity and holds a real grant. That is what makes
      // this test able to fail: if the primaryResolved gate is removed, 912's
      // memberships get fetched and 32880 leaks onto 913's identity.
      if (path === '/People' && filter.includes('Id eq 912')) {
        return rockResponse([{ Id: 912, FirstName: 'Valid', LastName: 'Household' }]);
      }
      if (path === '/People' && filter.includes("Email eq 'shared@favor.church'")) {
        return rockResponse([{ Id: 913, FirstName: 'Other', LastName: 'Household' }]);
      }
      if (path === '/GroupMembers' && filter.includes('PersonId eq 912')) {
        return rockResponse([{ Id: 2, GroupId: 32880, GroupRoleId: 1, GroupTypeId: 1, GroupMemberStatus: '1' }]);
      }
      if (path === '/Groups' && filter === 'GroupTypeId eq 1') {
        return rockResponse([{ Id: 32880, GroupTypeId: 1, Name: 'GLB | Web Developer', ParentGroupId: null }]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([911, 912], 'shared@favor.church');

    expect(result.contact.id).toBe(913);
    // 912's grant must NOT have been unioned onto 913's identity.
    expect(result.rolesMap.editor).toBeUndefined();
    const groupMemberCalls = mockFetch.mock.calls
      .map(([input]) => decodeURIComponent(String(input)))
      .filter((url) => url.includes('/GroupMembers'));
    expect(groupMemberCalls.some((url) => url.includes('PersonId eq 912'))).toBe(false);
  });

  it('adds rostered-only keys from Scheduler attendances, excluding Grow schedules', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People') return rockResponse([{ Id: 410, FirstName: 'Rostered', LastName: 'Volunteer' }]);
      if (path === '/GroupMembers') return rockResponse([]);
      if (path === '/PersonAlias') return rockResponse([{ Id: 9410 }]);
      if (path === '/Attendances') {
        return rockResponse([
          { OccurrenceId: 1, CampusId: 1, StartDateTime: '2099-09-27T15:00:00' },
          { OccurrenceId: 2, CampusId: 1, StartDateTime: '2099-09-27T15:00:00' },
        ]);
      }
      if (path === '/AttendanceOccurrences') {
        return rockResponse([
          { Id: 1, ScheduleId: 311, OccurrenceDate: '2099-09-27T00:00:00' },
          { Id: 2, ScheduleId: 752, OccurrenceDate: '2099-09-27T00:00:00' },
        ]);
      }
      if (path === '/Schedules') return rockResponse([{ Id: 752, Name: 'MNL Grow - Build x FDNA', iCalendarContent: '' }]);
      return rockResponse([]);
    });

    const result = await rockResolveAccess([410]);

    expect(result.rolesMap.rosteredViewer).toEqual(['MNL:2099-09-27:15:00:00']);
    expect(result.rolesMap.growViewer).toEqual(['752:2099-09-27']);
    expect(result.rolesMap.viewer).toBeUndefined();

    const attendanceCalls = mockFetch.mock.calls
      .map(([input]) => decodeURIComponent(String(input).replace(/\+/g, ' ')))
      .filter((url) => url.includes('/Attendances'));
    expect(attendanceCalls.length).toBe(1);
    expect(attendanceCalls[0]).toContain('(ScheduledToAttend eq true or RequestedToAttend eq true)');
    expect(attendanceCalls[0]).toContain("RSVP ne '2'");
  });

  it('grants no rostered key for an upcoming occurrence Rock cancelled, and keeps past ones (#246)', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People') return rockResponse([{ Id: 4246, FirstName: 'Rostered', LastName: 'Volunteer' }]);
      if (path === '/GroupMembers') return rockResponse([]);
      if (path === '/PersonAlias') return rockResponse([{ Id: 94246 }]);
      if (path === '/Attendances') {
        return rockResponse([
          { OccurrenceId: 1, CampusId: 1, StartDateTime: '2099-12-27T10:00:00' },
          { OccurrenceId: 2, CampusId: 1, StartDateTime: '2099-12-27T15:00:00' },
          { OccurrenceId: 3, CampusId: 1, StartDateTime: '2099-12-27T17:00:00' },
          { OccurrenceId: 4, CampusId: 1, StartDateTime: '2000-01-02T17:00:00' },
        ]);
      }
      if (path === '/AttendanceOccurrences') {
        return rockResponse([
          { Id: 1, ScheduleId: 501, GroupId: 77, OccurrenceDate: '2099-12-27T00:00:00' },
          { Id: 2, ScheduleId: 502, GroupId: 77, OccurrenceDate: '2099-12-27T00:00:00' },
          { Id: 3, ScheduleId: 503, GroupId: 77, OccurrenceDate: '2099-12-27T00:00:00' },
          { Id: 4, ScheduleId: 503, GroupId: 77, OccurrenceDate: '2000-01-02T00:00:00' },
        ]);
      }
      if (path === '/Groups' && (url.searchParams.get('$filter') || '').includes('Id eq 77')) {
        return rockResponse([{ Id: 77, CampusId: 1 }]);
      }
      if (path === '/Schedules' && (url.searchParams.get('$filter') || '').includes('Id eq 501')) {
        const ical = (start: string, extra = '') =>
          `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20991213T${start}\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\n${extra}END:VEVENT\r\nEND:VCALENDAR`;
        return rockResponse([
          { Id: 501, IsActive: true, iCalendarContent: ical('100000') },
          { Id: 502, IsActive: true, iCalendarContent: ical('150000', 'EXDATE:20991227/P1D\r\n') },
          { Id: 503, IsActive: false, iCalendarContent: ical('170000') },
        ]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([4246]);

    expect(result.rolesMap.rosteredViewer).toEqual(['MNL:2099-12-27:10:00:00', 'MNL:2000-01-02:17:00:00']);
    const scheduleCalls = mockFetch.mock.calls.filter(([input]) =>
      decodeURIComponent(String(input).replace(/\+/g, ' ')).includes('Id eq 501'),
    ).filter(([input]) => String(input).includes('/Schedules'));
    expect(scheduleCalls.length).toBe(1);
    for (const [, init] of scheduleCalls) expect((init as RequestInit).cache).toBe('no-store');
  });

  it('reads a long roster in chunks under Rock\'s 100-node filter limit instead of dropping roster access', async () => {
    const days = Array.from({ length: 25 }, (_, i) => String(i + 1).padStart(2, '0'));
    const idsIn = (filter: string, field: string) =>
      [...filter.matchAll(new RegExp(`\\b${field} eq (\\d+)`, 'g'))].map((m) => Number(m[1]));
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') ?? '';
      // Rock 400s past 100 expression nodes; about 25 "x eq n" terms is already over.
      if ((filter.match(/ eq /g) ?? []).length > 20) {
        return {
          ok: false,
          status: 400,
          headers: new Headers(),
          text: async () => '{"Message":"The node count limit of \'100\' has been exceeded."}',
        } as Response;
      }
      if (path === '/People') return rockResponse([{ Id: 415, FirstName: 'Busy', LastName: 'Volunteer' }]);
      if (path === '/GroupMembers') return rockResponse([]);
      if (path === '/PersonAlias') return rockResponse([{ Id: 9415 }]);
      if (path === '/Attendances') {
        return rockResponse(
          days.map((dd, i) => ({ OccurrenceId: 100 + i, CampusId: 1, StartDateTime: `2099-10-${dd}T15:00:00` })),
        );
      }
      if (path === '/AttendanceOccurrences') {
        return rockResponse(
          idsIn(filter, 'Id').map((id) => ({
            Id: id,
            ScheduleId: 2000 + id,
            OccurrenceDate: `2099-10-${days[id - 100]}T00:00:00`,
          })),
        );
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([415]);

    expect(result.accessDiagnostics?.rosterLookupFailed).toBeFalsy();
    expect(warnSpy).not.toHaveBeenCalledWith(
      expect.stringContaining('roster/Grow access lookup failed'),
      expect.anything(),
    );
    expect(result.rolesMap.rosteredViewer).toEqual(days.map((dd) => `MNL:2099-10-${dd}:15:00:00`));

    const occurrenceCalls = mockFetch.mock.calls
      .map(([input]) => new URL(String(input)))
      .filter((url) => url.pathname.endsWith('/AttendanceOccurrences'));
    expect(occurrenceCalls).toHaveLength(3);
    for (const url of occurrenceCalls) {
      expect(idsIn(url.searchParams.get('$filter') ?? '', 'Id').length).toBeLessThanOrEqual(10);
    }
    warnSpy.mockRestore();
  });

  it('exercises the full fetch path with a checked-in attendance (CampusId null, StartDateTime 06:33:26) and asserts rosteredViewer keys', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') || '';

      if (path === '/People') {
        return rockResponse([{ Id: 411, FirstName: 'Bryan', LastName: 'Opano' }]);
      }
      if (path === '/GroupMembers') return rockResponse([]);
      if (path === '/PersonAlias') return rockResponse([{ Id: 9411 }]);
      if (path === '/Attendances') {
        return rockResponse([
          { OccurrenceId: 10, CampusId: null, StartDateTime: '2026-10-04T06:33:26' },
        ]);
      }
      if (path === '/AttendanceOccurrences') {
        return rockResponse([
          { Id: 10, ScheduleId: 564, OccurrenceDate: '2026-10-04T00:00:00', GroupId: 1001 },
        ]);
      }
      if (path === '/Schedules') {
        if (filter.includes('Id eq 564')) {
          expect(url.searchParams.get('$select')).toContain('WeeklyTimeOfDay');
          return rockResponse([
            {
              Id: 564,
              Name: 'MNL Crowne 9AM',
              iCalendarContent: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART:20260816T090000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\nEND:VEVENT\r\nEND:VCALENDAR',
              WeeklyTimeOfDay: '09:00:00',
            },
          ]);
        }
        return rockResponse([]);
      }
      if (path === '/Groups') {
        if (filter.includes('Id eq 1001')) {
          return rockResponse([{ Id: 1001, CampusId: 1 }]);
        }
        return rockResponse([]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([411]);

    expect(result.rolesMap.rosteredViewer).toEqual(['MNL:2026-10-04:09:00:00']);
  });

  it('keeps keys for both 9AM and 11:30AM when a volunteer is rostered for both and checked in', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') || '';

      if (path === '/People') return rockResponse([{ Id: 412, FirstName: 'Multi', LastName: 'Rostered' }]);
      if (path === '/GroupMembers') return rockResponse([]);
      if (path === '/PersonAlias') return rockResponse([{ Id: 9412 }]);
      if (path === '/Attendances') {
        return rockResponse([
          { OccurrenceId: 10, CampusId: null, StartDateTime: '2026-10-04T06:33:26' },
          { OccurrenceId: 11, CampusId: null, StartDateTime: '2026-10-04T08:52:10' },
        ]);
      }
      if (path === '/AttendanceOccurrences') {
        return rockResponse([
          { Id: 10, ScheduleId: 564, OccurrenceDate: '2026-10-04T00:00:00', GroupId: 1001 },
          { Id: 11, ScheduleId: 557, OccurrenceDate: '2026-10-04T00:00:00', GroupId: 1001 },
        ]);
      }
      if (path === '/Schedules') {
        if (filter.includes('Id eq 564') || filter.includes('Id eq 557')) {
          return rockResponse([
            {
              Id: 564,
              Name: 'MNL Crowne 9AM',
              iCalendarContent: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART:20260816T090000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\nEND:VEVENT\r\nEND:VCALENDAR',
              WeeklyTimeOfDay: '09:00:00',
            },
            {
              Id: 557,
              Name: 'MNL Crowne 11:30AM',
              iCalendarContent: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART:20260816T113000\r\nRRULE:FREQ=WEEKLY;BYDAY=SU\r\nEND:VEVENT\r\nEND:VCALENDAR',
              WeeklyTimeOfDay: '11:30:00',
            },
          ]);
        }
        return rockResponse([]);
      }
      if (path === '/Groups') {
        return rockResponse([{ Id: 1001, CampusId: 1 }]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([412]);

    expect(result.rolesMap.rosteredViewer).toEqual([
      'MNL:2026-10-04:09:00:00',
      'MNL:2026-10-04:11:30:00',
    ]);
  });

  it('yields no rostered key when team group CampusId is null and attendance CampusId is null', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') || '';

      if (path === '/People') return rockResponse([{ Id: 413, FirstName: 'NoCampus', LastName: 'Volunteer' }]);
      if (path === '/GroupMembers') return rockResponse([]);
      if (path === '/PersonAlias') return rockResponse([{ Id: 9413 }]);
      if (path === '/Attendances') {
        return rockResponse([
          { OccurrenceId: 12, CampusId: null, StartDateTime: '2026-10-04T06:33:26' },
        ]);
      }
      if (path === '/AttendanceOccurrences') {
        return rockResponse([
          { Id: 12, ScheduleId: 564, OccurrenceDate: '2026-10-04T00:00:00', GroupId: 1002 },
        ]);
      }
      if (path === '/Schedules') {
        if (filter.includes('Id eq 564')) {
          return rockResponse([
            { Id: 564, Name: 'MNL Crowne 9AM', iCalendarContent: '', WeeklyTimeOfDay: '09:00:00' },
          ]);
        }
        return rockResponse([]);
      }
      if (path === '/Groups') {
        return rockResponse([{ Id: 1002, CampusId: null }]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([413]);

    expect(result.rolesMap.rosteredViewer).toBeUndefined();
  });

  it('resolves schedule time from WeeklyTimeOfDay when iCal is absent, and falls through to attendance StartDateTime when WeeklyTimeOfDay is null or malformed', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') || '';

      if (path === '/People') return rockResponse([{ Id: 414, FirstName: 'FallThrough', LastName: 'Volunteer' }]);
      if (path === '/GroupMembers') return rockResponse([]);
      if (path === '/PersonAlias') return rockResponse([{ Id: 9414 }]);
      if (path === '/Attendances') {
        return rockResponse([
          { OccurrenceId: 20, CampusId: null, StartDateTime: '2026-10-04T06:33:26' },
          { OccurrenceId: 21, CampusId: null, StartDateTime: '2026-10-04T15:00:00' },
          { OccurrenceId: 22, CampusId: null, StartDateTime: '2026-10-04T17:00:00' },
        ]);
      }
      if (path === '/AttendanceOccurrences') {
        return rockResponse([
          { Id: 20, ScheduleId: 564, OccurrenceDate: '2026-10-04T00:00:00', GroupId: 1001 },
          { Id: 21, ScheduleId: 565, OccurrenceDate: '2026-10-04T00:00:00', GroupId: 1001 },
          { Id: 22, ScheduleId: 566, OccurrenceDate: '2026-10-04T00:00:00', GroupId: 1001 },
        ]);
      }
      if (path === '/Schedules') {
        const results = [];
        if (filter.includes('564')) {
          results.push({ Id: 564, Name: 'MNL Crowne 9AM', iCalendarContent: '', WeeklyTimeOfDay: '09:00:00' });
        }
        if (filter.includes('565')) {
          results.push({ Id: 565, Name: 'MNL Crowne 3PM', iCalendarContent: null, WeeklyTimeOfDay: null });
        }
        if (filter.includes('566')) {
          results.push({ Id: 566, Name: 'MNL Crowne 5PM', iCalendarContent: '', WeeklyTimeOfDay: 'malformed' });
        }
        return rockResponse(results);
      }
      if (path === '/Groups') {
        return rockResponse([{ Id: 1001, CampusId: 1 }]);
      }
      return rockResponse([]);
    });

    const result = await rockResolveAccess([414]);

    expect(result.rolesMap.rosteredViewer).toEqual([
      'MNL:2026-10-04:09:00:00',
      'MNL:2026-10-04:15:00:00',
      'MNL:2026-10-04:17:00:00',
    ]);
  });

  it('sets isMinistryTeamVolunteer to true from active GroupType 23 memberships', async () => {
    // Person 101 has GroupType 23 membership (GroupId 19109) in responseFor
    const result = await rockResolveAccess([101]);

    expect(result.isMinistryTeamVolunteer).toBe(true);
    expect(result.access.isMinistryTeamVolunteer).toBe(true);
    expect(result.accessDiagnostics?.membershipCountsByGroupType[23]).toBe(1);
    expect(result.accessDiagnostics?.personResolved).toBe(true);
  });

  it('sets isMinistryTeamVolunteer to false for non-member with zero GroupType 23 memberships', async () => {
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People') {
        return rockResponse([{ Id: 102, FirstName: 'Non', LastName: 'Volunteer', Email: 'non@example.com' }]);
      }
      if (path === '/GroupMembers') {
        // Only GroupType 1 membership, no GroupType 23
        return rockResponse([
          { Id: 10, GroupId: 32879, GroupRoleId: 1, GroupTypeId: 1, GroupMemberStatus: '1' },
        ]);
      }
      return rockResponse(responseFor(path, url));
    });

    const result = await rockResolveAccess([102]);

    expect(result.isMinistryTeamVolunteer).toBe(false);
    expect(result.access.isMinistryTeamVolunteer).toBe(false);
    expect(result.accessDiagnostics?.membershipCountsByGroupType[23]).toBeUndefined();
    expect(result.accessDiagnostics?.personResolved).toBe(true);
  });

  it('proves a failing fetchKidsScheduleIds yields rosterLookupFailed=true and partial=true', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockFetchKidsScheduleIds.mockRejectedValueOnce(new Error('Rock Categories failure'));

    const result = await rockResolveAccess([101]);

    expect(result.rosterLookupFailed).toBe(true);
    expect(result.partial).toBe(true);
    expect(result.accessDiagnostics?.rosterLookupFailed).toBe(true);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('[runsheet-access] roster/Grow access lookup failed'),
      expect.any(Error),
    );

    warnSpy.mockRestore();
  });

  it('reads secondary ids together and keeps their order, primary first, whatever order Rock answers in', async () => {
    const started: number[] = [];
    const answer = new Map<number, () => void>();
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path !== '/People') return rockResponse([]);
      const id = Number(/Id eq (\d+)/.exec(url.searchParams.get('$filter') ?? '')?.[1]);
      started.push(id);
      if (id !== 101) await new Promise<void>((resolve) => answer.set(id, resolve));
      return rockResponse([{ Id: id, FirstName: 'P', LastName: String(id), PrimaryCampusId: id - 100 }]);
    });

    const pending = rockResolveAccess([101, 103, 102]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(started).toEqual([101, 103, 102]);
    answer.get(102)?.();
    await new Promise((resolve) => setTimeout(resolve, 5));
    answer.get(103)?.();

    const result = await pending;
    expect(result.contact.id).toBe(101);
    expect(result.access.campusIds).toEqual([1, 3, 2]);
    const memberReads = mockFetch.mock.calls
      .map(([input]) => new URL(String(input)))
      .filter((url) => url.pathname.endsWith('/GroupMembers'))
      .map((url) => Number(/PersonId eq (\d+)/.exec(url.searchParams.get('$filter') ?? '')?.[1]));
    expect(memberReads).toEqual([101, 103, 102]);
  });

  describe('when Rock never answers', () => {
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    let timeoutSpy: ReturnType<typeof jest.spyOn>;

    beforeEach(() => {
      timeoutSpy = jest.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(10));
    });
    afterEach(() => timeoutSpy.mockRestore());

    /** A request that settles only when its signal aborts, like a hung socket. */
    const hang = (init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });

    it('gives up on the signed-in person after 15 s instead of stalling the page', async () => {
      mockFetch.mockImplementation((_input, init) => hang(init));

      await expect(rockResolveAccess([101])).rejects.toMatchObject({ name: 'TimeoutError' });
      expect(timeoutSpy).toHaveBeenCalledWith(15000);
    });

    it('keeps team access and marks the result partial when only the roster read hangs', async () => {
      mockFetch.mockImplementation(async (input, init) => {
        const url = new URL(String(input));
        const path = url.pathname.replace(/^\/api/, '');
        if (path === '/PersonAlias') return hang(init);
        return rockResponse(responseFor(path, url));
      });

      const result = await rockResolveAccess([101]);

      expect(result.rolesMap.editor).toEqual(['32879', '19109']);
      expect(result.rosterLookupFailed).toBe(true);
      expect(result.partial).toBe(true);
    });
  });
});

describe('rockResolveAccess with fresh reads', () => {
  const mockFetch = jest.fn<typeof fetch>();
  const caller = { personId: 101, personIds: [101] } as CallerSession;

  beforeEach(() => {
    jest.clearAllMocks();
    mockReadRockObjectCache.mockResolvedValue({ hit: false });
    mockFetchKidsScheduleIds.mockResolvedValue(new Set<number>());
    global.fetch = withActiveGroups(mockFetch);
  });

  it('reads the person from Rock on a fresh read, and leaves the cached record as it was', async () => {
    const cache = new Map<string, unknown>();
    const keyOf = (url: string, params: unknown) => url + JSON.stringify(params);
    mockReadRockObjectCache.mockImplementation(async (url, _method, params) =>
      cache.has(keyOf(url, params)) ? { hit: true, value: cache.get(keyOf(url, params)) } : { hit: false },
    );
    mockWriteRockObjectCache.mockImplementation(async (url, _method, params, value) => {
      cache.set(keyOf(url, params), value);
    });

    let firstName = 'Old';
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      if (path === '/People') {
        return rockResponse([{ Id: 101, FirstName: firstName, LastName: 'Editor', Email: 'editor@example.com', PrimaryCampusId: 1 }]);
      }
      return rockResponse(responseFor(path, url));
    });

    const first = await rockResolveAccess([101]);
    expect(first.contact.firstName).toBe('Old');

    firstName = 'New';
    mockReadRockObjectCache.mockClear();
    mockWriteRockObjectCache.mockClear();
    const callsBeforeFresh = mockFetch.mock.calls.length;
    const fresh = await runAsCaller(caller, () => rockResolveAccess([101]), { fresh: true });
    expect(fresh.contact.firstName).toBe('New');
    expect(mockReadRockObjectCache).not.toHaveBeenCalled();
    expect(mockWriteRockObjectCache).not.toHaveBeenCalled();
    const freshRequests = mockFetch.mock.calls.slice(callsBeforeFresh);
    expect(freshRequests.length).toBeGreaterThan(0);
    for (const [, init] of freshRequests) {
      expect(init?.cache).toBe('no-store');
      expect(init && 'next' in init).toBe(false);
    }

    const after = await rockResolveAccess([101]);
    expect(after.contact.firstName).toBe('Old');
  });
});

describe('rockResolveAccess counts active groups only', () => {
  type Row = Record<string, unknown> & { Id: number; GroupTypeId: number };
  const group = (Id: number, GroupTypeId: number, Name: string, ParentGroupId: number | null = null): Row => ({ Id, GroupTypeId, Name, ParentGroupId, IsActive: true });
  const GLOBAL_BY_ID = group(4, 99, 'Made-up global editors');
  const WEB_DEVELOPER = group(32880, 1, 'GLB | Web Developer');
  const DEPARTMENT_ADMIN = group(57919, 28, 'MNL Department Admins');
  const MANILA_STAFF = group(7002, 28, 'MNL Staff', 32893);
  const BRISBANE_STAFF = group(7003, 28, 'BNE Staff', 32898);
  const PRODUCTION = group(20001, 23, 'MNL Production Team', 57);
  const KIDS_TEAM = group(19098, 23, 'MNL Favor Kids Team', 57);
  const GROW_TEAM = group(19108, 23, 'MNL Grow Team', 57);

  const PRIMARY = 101;
  const SECONDARY = 102;
  const mockFetch = jest.fn<typeof fetch>();
  /** The groups each person is in, as the made-up Rock holds them now. */
  let teams: Record<number, Row[]>;
  /** Ids of groups whose read of being active fails. */
  let broken: number[];

  const off = (one: Row): Row => ({ ...one, IsActive: false });
  const activeReads = () =>
    mockFetch.mock.calls.flatMap(([input, init]) => {
      const ids = activeGroupsAsked(input);
      return ids ? [{ ids, init }] : [];
    });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockReadRockObjectCache.mockImplementation(async () => ({ hit: false }));
    mockWriteRockObjectCache.mockImplementation(async () => undefined);
    mockFetchKidsScheduleIds.mockResolvedValue(new Set<number>());
    teams = {};
    broken = [];
    mockFetch.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const path = url.pathname.replace(/^\/api/, '');
      const filter = url.searchParams.get('$filter') ?? '';
      const all = Object.values(teams).flat();
      if (path === '/People') {
        return rockResponse([{ Id: Number(/^Id eq (\d+)/.exec(filter)?.[1]), FirstName: 'Made-up', LastName: 'Person', PrimaryCampusId: 1 }]);
      }
      if (path === '/GroupMembers') {
        const own = teams[Number(/PersonId eq (\d+)/.exec(filter)?.[1])] ?? [];
        return rockResponse(own.map(({ Id, GroupTypeId }) => ({ Id: Id * 10, GroupId: Id, GroupTypeId, GroupRoleId: 24, GroupMemberStatus: 1 })));
      }
      if (path === '/GroupTypeRoles') return rockResponse([{ Id: 24, Name: 'Member', IsLeader: false }, { Id: 75, Name: 'Team Leader', IsLeader: true }]);
      const asked = activeGroupsAsked(input);
      if (asked?.some((id) => broken.includes(id))) return new Response('down', { status: 500 });
      if (asked) return rockResponse(all.filter(({ Id }) => asked.includes(Id)).map(({ Id, IsActive }) => ({ Id, IsActive })));
      if (path === '/Groups') return rockResponse(all.filter(({ GroupTypeId }) => filter === `GroupTypeId eq ${GroupTypeId}`));
      return rockResponse([]);
    });
    global.fetch = mockFetch;
  });
  afterEach(() => jest.mocked(console.warn).mockRestore());

  const NONE = {
    runsheetCampuses: [],
    runsheetEditCampuses: [],
    teamRunsheetCampuses: [],
    kidsTeamCampuses: [],
    growTeamCampuses: [],
    isMinistryTeamVolunteer: false,
  };

  it.each<[string, Row, Record<string, unknown>]>([
    ['global by id', GLOBAL_BY_ID, { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] }],
    ['GLB | Web Developer by name', WEB_DEVELOPER, { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'] }],
    ['department admin', DEPARTMENT_ADMIN, { runsheetCampuses: ['MNL'], runsheetEditCampuses: [], teamRunsheetCampuses: ['MNL'] }],
    ['org unit', MANILA_STAFF, { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] }],
    ['ministry team', PRODUCTION, { runsheetCampuses: ['MNL'], runsheetEditCampuses: [], isMinistryTeamVolunteer: true }],
    ['Kids team', KIDS_TEAM, { runsheetCampuses: ['MNL'], kidsTeamCampuses: ['MNL'], isMinistryTeamVolunteer: true }],
    ['Grow team', GROW_TEAM, { runsheetCampuses: ['MNL'], growTeamCampuses: ['MNL'], isMinistryTeamVolunteer: true }],
  ])('%s: gives access while the group is active, and none once it is switched off', async (_kind, one, access) => {
    teams = { [PRIMARY]: [one] };
    const active = await rockResolveAccess([PRIMARY]);
    expect(active.access).toMatchObject(access);
    expect(active.rolesMap.viewer).toEqual([String(one.Id)]);

    teams = { [PRIMARY]: [off(one)] };
    const inactive = await rockResolveAccess([PRIMARY]);
    expect(inactive.rolesMap).toEqual({});
    expect(inactive.access).toMatchObject(NONE);
    expect(inactive.partial).toBeUndefined();
  });

  it('keeps only the rights of the active group when the other is switched off', async () => {
    teams = { [PRIMARY]: [MANILA_STAFF, off(BRISBANE_STAFF), off(GLOBAL_BY_ID)] };
    const { rolesMap, access } = await rockResolveAccess([PRIMARY]);
    expect(rolesMap).toEqual({ editor: ['7002'], viewer: ['7002'] });
    expect(access.runsheetCampuses).toEqual(['MNL']);
    expect(access.runsheetEditCampuses).toEqual(['MNL']);
  });

  it('gives no access for a group Rock has no row for', async () => {
    teams = { [PRIMARY]: [MANILA_STAFF] };
    const answer = mockFetch.getMockImplementation()!;
    mockFetch.mockImplementation(async (input, init) => (activeGroupsAsked(input) ? rockResponse([]) : answer(input, init)));
    const result = await rockResolveAccess([PRIMARY]);
    expect(activeReads()).toHaveLength(1);
    expect(result.rolesMap).toEqual({});
    expect(result.access).toMatchObject(NONE);
  });

  describe.each<[string, () => Row, string]>([
    ['a failed read', () => (broken.push(BRISBANE_STAFF.Id), BRISBANE_STAFF), 'Rock API error 500'],
    ['a row without IsActive', () => ({ ...BRISBANE_STAFF, IsActive: undefined }), 'whether a group is active'],
    ['a row with IsActive null', () => ({ ...BRISBANE_STAFF, IsActive: null }), 'whether a group is active'],
  ])('%s of the groups', (_what, unread, message) => {
    it('rejects for the signed-in person', async () => {
      teams = { [PRIMARY]: [MANILA_STAFF, unread()] };
      await expect(rockResolveAccess([PRIMARY])).rejects.toThrow(message);
    });

    it('drops a secondary id and marks the result partial', async () => {
      teams = { [PRIMARY]: [MANILA_STAFF], [SECONDARY]: [unread()] };
      const result = await rockResolveAccess([PRIMARY, SECONDARY]);
      expect(result.partial).toBe(true);
      expect(result.rolesMap).toEqual({ editor: ['7002'], viewer: ['7002'] });
      expect(result.access.runsheetCampuses).toEqual(['MNL']);
    });
  });

  it('reads more than 10 groups in chunks, each group once', async () => {
    const many = Array.from({ length: 23 }, (_, at) => group(20001 + at, 23, `MNL Made-up Team ${at}`, 57));
    // One switched off in the first chunk and one in the last.
    teams = { [PRIMARY]: many.map((one, at) => (at === 3 || at === 22 ? off(one) : one)) };
    const result = await rockResolveAccess([PRIMARY]);
    expect(activeReads().map(({ ids }) => ids.length)).toEqual([10, 10, 3]);
    expect(activeReads().flatMap(({ ids }) => ids)).toEqual(many.map(({ Id }) => Id));
    expect(result.rolesMap.viewer).toEqual(many.filter((_, at) => at !== 3 && at !== 22).map(({ Id }) => String(Id)));
  });

  it('reads the groups from Rock itself on a fresh read, whatever the cache holds', async () => {
    teams = { [PRIMARY]: [off(MANILA_STAFF)] };
    mockReadRockObjectCache.mockImplementation(async (_path, _method, params) =>
      params?.$select === 'Id,IsActive' ? { hit: true, value: [{ Id: MANILA_STAFF.Id, IsActive: true }] } : { hit: false },
    );
    expect((await rockResolveAccess([PRIMARY])).rolesMap.editor).toEqual(['7002']);
    expect(activeReads()).toEqual([]);

    const caller = { personId: PRIMARY, personIds: [PRIMARY] } as CallerSession;
    for (const fresh of [
      () => rockResolveAccess([PRIMARY], undefined, { noCache: true }),
      () => runAsCaller(caller, () => rockResolveAccess([PRIMARY]), { fresh: true }),
    ]) {
      mockFetch.mockClear();
      expect((await fresh()).rolesMap).toEqual({});
      expect(activeReads().map(({ init }) => init?.cache)).toEqual(['no-store']);
    }
  });
});
