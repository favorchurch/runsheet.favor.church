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
import { getLeaderScope, getLeaderTeamGrid, searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import * as actionModule from '@/server-actions/v3/roster/leader/read/leaderReadActions';

const mockSession = jest.mocked(getRockSession);
const mockGet = jest.mocked(rockGet);

let db: FakeDb;
let rock: ReturnType<typeof fakeRock>;

function installRock(faults: Record<string, number> = {}) {
  rock = fakeRock(db, { faults });
  mockGet.mockImplementation(rock.get as any);
}

beforeEach(() => {
  clearLeaderRefusedLookupsForTests();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = leaderWorld();
  installRock();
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

  it.each([undefined, null])('fails the read when Rock does not say whether a led team is active (%s)', async (IsActive) => {
    db.Groups.find((g) => g.Id === 5001)!.IsActive = IsActive;
    expect(await getLeaderScope()).toMatchObject({ ok: false, kind: 'read-failed' });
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
    installRock({ '/GroupTypeRoles': 500 });
    const data = await scope();
    expect(data.usedLeaderRoleFallback).toBe(true);
    expect(data.teams.map((t) => t.groupId)).toEqual([5002, 5001, 5004]);
    expect(data.degraded).toEqual([{ call: 'GET /GroupTypeRoles', status: null }]);
  });

  it('notes a refused role lookup with its status and still decides leadership', async () => {
    installRock({ '/GroupTypeRoles': 401 });
    const data = await scope();
    expect(data.degraded).toEqual([{ call: 'GET /GroupTypeRoles', status: 401 }]);
    expect(data.isLeader).toBe(true);
  });

  it.each([
    ['/GroupMembers', 401],
    ['/Groups', 403],
  ])('a refused %s read is a typed refusal naming the call, never an empty scope', async (path, status) => {
    installRock({ [path]: status });
    const result = await getLeaderScope();
    expect(result).toMatchObject({ ok: false, kind: 'refused', call: `GET ${path}`, status });
  });

  it('any other Rock failure is a plain read failure', async () => {
    installRock({ '/GroupMembers': 500 });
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

describe('leader scope: campus of a team with none', () => {
  const lead = (groupId: number, parent: number | null, extra: Record<string, unknown> = {}) => {
    db.Groups.push({ Id: groupId, Name: `Team ${groupId}`, GroupTypeId: 23, CampusId: null, ParentGroupId: parent, IsActive: true, ...extra });
    db.GroupMembers.push({ Id: groupId, GroupId: groupId, PersonId: 600, GroupRoleId: 20, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
  };
  const campusOf = async (groupId: number) => (await scope()).teams.find((t) => t.groupId === groupId)?.campus;

  beforeEach(() => {
    mockSession.mockResolvedValue(leaderSession(600));
    db.Groups.push({ Id: 59, Name: 'BNE Ministry Teams', GroupTypeId: 23, CampusId: null, ParentGroupId: null, IsActive: true });
  });

  it('follows a chain of several parents up to the campus ministry root', async () => {
    db.Groups.push({ Id: 8801, Name: 'Dept', GroupTypeId: 23, CampusId: null, ParentGroupId: 59, IsActive: true }, { Id: 8802, Name: 'Unit', GroupTypeId: 23, CampusId: null, ParentGroupId: 8801, IsActive: true });
    lead(8803, 8802);
    const team = (await scope()).teams.find((t) => t.groupId === 8803);
    expect(team).toMatchObject({ campus: 'BNE', timeZone: 'Australia/Brisbane' });
  });

  it('has no campus when the chain never reaches a root, and keeps the default zone', async () => {
    db.Groups.push({ Id: 8811, Name: 'Orphan parent', GroupTypeId: 23, CampusId: null, ParentGroupId: null, IsActive: true });
    lead(8812, 8811);
    expect(await campusOf(8812)).toBeNull();
  });

  it('ends on a parent cycle with no campus', async () => {
    db.Groups.push({ Id: 8821, Name: 'A', GroupTypeId: 23, CampusId: null, ParentGroupId: 8822, IsActive: true }, { Id: 8822, Name: 'B', GroupTypeId: 23, CampusId: null, ParentGroupId: 8821, IsActive: true });
    lead(8823, 8821);
    expect(await campusOf(8823)).toBeNull();
  });

  it('prefers the team\'s own Rock campus over its place in the tree', async () => {
    lead(8831, 59, { CampusId: 3 });
    expect(await campusOf(8831)).toBe('SEL');
  });
});

describe('leader scope: a refusal that comes from the session read', () => {
  it('is a typed refusal naming the access resolution, never a plain read failure', async () => {
    mockSession.mockRejectedValueOnce(new Error('Rock API error 403: forbidden'));
    expect(await getLeaderScope()).toMatchObject({ ok: false, kind: 'refused', call: 'GET (Rock access resolution)', status: 403 });
    mockSession.mockRejectedValueOnce(Object.assign(new Error('nope'), { status: 401 }));
    expect(await getLeaderTeamGrid({ groupId: 5001, from: '2026-12-06', to: '2026-12-06' })).toMatchObject({ ok: false, kind: 'refused', status: 401 });
    mockSession.mockRejectedValueOnce(new Error('Rock API error: 401 nope'));
    expect(await searchLeaderPicker({ groupId: 5001, locationId: 1001, scheduleId: 557, date: '2026-12-06' })).toMatchObject({ ok: false, kind: 'refused', status: 401 });
    expect(rock.calls).toHaveLength(0);
  });

  it('still reports any other session failure as a read failure', async () => {
    mockSession.mockRejectedValueOnce(new Error('Rock API error 500: boom'));
    expect(await getLeaderScope()).toMatchObject({ ok: false, kind: 'read-failed' });
  });
});

describe('the actions module', () => {
  it('exports only its async actions, which is all a Next "use server" file may export', () => {
    expect(Object.keys(actionModule).sort()).toEqual(['getLeaderScope', 'getLeaderTeamGrid', 'searchLeaderPicker']);
    for (const value of Object.values(actionModule)) expect(typeof value).toBe('function');
  });
});
