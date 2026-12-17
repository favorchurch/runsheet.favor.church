import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fakeRock, type FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { ANA, ME, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  RockHttpError: class RockHttpError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  },
}));
import { getLeaderScope } from '@/server-actions/v3/roster/leader/read/leaderReadActions';

const mockSession = jest.mocked(getRockSession);
const mockGet = jest.mocked(rockGet);

let db: FakeDb;
let rock: ReturnType<typeof fakeRock>;

function useRock(faults: Record<string, number> = {}) {
  rock = fakeRock(db, { faults });
  mockGet.mockImplementation(rock.get as any);
}

beforeEach(() => {
  clearLeaderRefusedLookupsForTests();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = leaderWorld();
  useRock();
  mockSession.mockResolvedValue(leaderSession(ME));
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function scope() {
  const result = await getLeaderScope();
  if (!result.ok) throw new Error(`expected a scope, got ${JSON.stringify(result)}`);
  return result.data;
}

describe('leader scope: who leads', () => {
  it('lists the serving teams the person leads, per campus, in campus order', async () => {
    const data = await scope();
    expect(data.isLeader).toBe(true);
    expect(data.teams.map((t) => [t.groupId, t.name, t.campus, t.timeZone])).toEqual([
      [5002, 'BNE Audio', 'BNE', 'Australia/Brisbane'],
      [5001, 'MNL Audio', 'MNL', 'Asia/Manila'],
      [5004, 'Uncampused Team', 'MNL', 'Asia/Manila'],
    ]);
    expect(data.campuses).toEqual(['BNE', 'MNL']);
    expect(data.usedLeaderRoleFallback).toBe(false);
  });

  it('does not make a plain member, a non-serving group, or an inactive team a led team', async () => {
    const ids = (await scope()).teams.map((t) => t.groupId);
    expect(ids).not.toContain(5003); // member role only
    expect(ids).not.toContain(5005); // GroupType 28, even in a leader role
    expect(ids).not.toContain(5006); // inactive
  });

  it('finds the campus of a team with none from its place under a campus ministry root', async () => {
    expect((await scope()).teams.find((t) => t.groupId === 5004)?.campus).toBe('MNL');
  });

  it('ignores a leader membership that is not active or is archived', async () => {
    db.GroupMembers.push(
      { Id: 900, GroupId: 5003, PersonId: ME, GroupRoleId: 20, GroupTypeId: 23, GroupMemberStatus: 0, IsArchived: false },
      { Id: 901, GroupId: 5003, PersonId: ME, GroupRoleId: 55, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: true },
    );
    expect((await scope()).teams.map((t) => t.groupId)).not.toContain(5003);
  });

  it('a Captain is never a leader, even when Rock flags the role as one', async () => {
    mockSession.mockResolvedValue(leaderSession(500));
    db.GroupMembers.push({ Id: 950, GroupId: 5001, PersonId: 500, GroupRoleId: 69, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
    const data = await scope();
    expect(data.isLeader).toBe(false);
    expect(data.teams).toEqual([]);
  });

  it('a person who only serves on a team gets an empty scope, not an error', async () => {
    mockSession.mockResolvedValue(leaderSession(ANA));
    const result = await getLeaderScope();
    expect(result).toMatchObject({ ok: true, data: { isLeader: false, teams: [], campuses: [] } });
  });

  it('runsheet edit access never grants leadership', async () => {
    mockSession.mockResolvedValue(
      leaderSession(300, {
        rolesMap: { editor: ['2', '46'], viewer: ['2'], rosteredViewer: ['MNL:2026-12-06:11:30:00'] },
        access: { campusIds: [1], runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'], teamRunsheetCampuses: ['ALL'] },
      }),
    );
    const result = await getLeaderScope();
    expect(result).toMatchObject({ ok: true, data: { isLeader: false, teams: [] } });
  });

  it('reads only the signed-in person\'s own memberships, never the household ids', async () => {
    mockSession.mockResolvedValue(leaderSession(300, { personIds: [300, ME] }));
    const result = await getLeaderScope();
    expect(result).toMatchObject({ ok: true, data: { isLeader: false } });
    const filters = rock.callsTo('/GroupMembers').map((c) => String(c.params.$filter));
    expect(filters.every((f) => f.includes('PersonId eq 300') && !f.includes(String(ME)))).toBe(true);
  });

  it('reads memberships and groups fresh, so a removed leader loses scope at once', async () => {
    await scope();
    expect(rock.callsTo('/GroupMembers').every((c) => c.noCache)).toBe(true);
    expect(rock.callsTo('/Groups').every((c) => c.noCache)).toBe(true);
  });
});

describe('leader scope: Rock lookups and failures', () => {
  it('uses the known leader roles when the role lookup fails soft, and says so', async () => {
    useRock({ '/GroupTypeRoles': 500 });
    const data = await scope();
    expect(data.usedLeaderRoleFallback).toBe(true);
    expect(data.teams.map((t) => t.groupId)).toEqual([5002, 5001, 5004]);
    expect(data.degraded).toEqual([{ call: 'GET /GroupTypeRoles', status: null }]);
  });

  it('notes a refused role lookup with its status and still decides leadership', async () => {
    useRock({ '/GroupTypeRoles': 401 });
    const data = await scope();
    expect(data.degraded).toEqual([{ call: 'GET /GroupTypeRoles', status: 401 }]);
    expect(data.isLeader).toBe(true);
  });

  it.each([
    ['/GroupMembers', 401],
    ['/Groups', 403],
  ])('a refused %s read is a typed refusal naming the call, never an empty scope', async (path, status) => {
    useRock({ [path]: status });
    const result = await getLeaderScope();
    expect(result).toMatchObject({ ok: false, kind: 'refused', call: `GET ${path}`, status });
  });

  it('any other Rock failure is a plain read failure', async () => {
    useRock({ '/GroupMembers': 500 });
    expect(await getLeaderScope()).toMatchObject({ ok: false, kind: 'read-failed' });
  });

  it('reports a signed-out visitor, a sign-in with no Rock person, and a session failure', async () => {
    mockSession.mockRejectedValueOnce(new Error('FORBIDDEN'));
    expect(await getLeaderScope()).toMatchObject({ ok: false, kind: 'signed-out' });
    mockSession.mockResolvedValueOnce(leaderSession(0));
    expect(await getLeaderScope()).toMatchObject({ ok: false, kind: 'no-person' });
    mockSession.mockRejectedValueOnce(new Error('redis down'));
    expect(await getLeaderScope()).toMatchObject({ ok: false, kind: 'read-failed' });
    expect(rock.calls).toHaveLength(0);
  });

  it('keeps a team Rock holds in more than one leader membership once', async () => {
    db.GroupMembers.push({ Id: 960, GroupId: 5001, PersonId: ME, GroupRoleId: 75, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
    expect((await scope()).teams.filter((t) => t.groupId === 5001)).toHaveLength(1);
  });
});
