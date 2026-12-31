import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fakeRock, type FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { ANA, BEN, ME, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { getViewerScope, getViewerTeamGrid } from '@/server-actions/v3/roster/viewer/viewerReadActions';
import { NORA, SAM, TITLE, VERA, ZED, withViewers } from '@/server-actions/v3/roster/viewer/viewerWorld.testkit';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  RockHttpError: class RockHttpError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  },
}));

const mockSession = jest.mocked(getRockSession);
const mockGet = jest.mocked(rockGet);

let db: FakeDb;
let rock: ReturnType<typeof fakeRock>;

function installRock(faults: Record<string, number> = {}) {
  rock = fakeRock(db, { faults });
  mockGet.mockImplementation(rock.get as any);
}

const as = (personId: number, overrides: Record<string, unknown> = {}) => mockSession.mockResolvedValue(leaderSession(personId, overrides));

beforeEach(() => {
  clearLeaderRefusedLookupsForTests();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = withViewers(leaderWorld());
  installRock();
  as(ANA);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const DECEMBER = { from: '2026-12-06', to: '2026-12-27' };

async function scope() {
  const result = await getViewerScope();
  if (!result.ok) throw new Error(`expected a scope, got ${JSON.stringify(result)}`);
  return result.data;
}
const ids = (s: Awaited<ReturnType<typeof scope>>) => s.teams.map((t) => t.groupId);

describe('getViewerScope: members', () => {
  it('lists every active team the person belongs to, in any role, and reports a member', async () => {
    const s = await scope();
    expect(s).toMatchObject({ personId: ANA, kind: 'member', staffCampus: null, campuses: ['MNL'] });
    // MNL Audio (Member) and MNL Lights (Member). Nothing else, and no team they are merely scheduled on.
    expect(s.teams.map((t) => [t.groupId, t.name, t.via, t.led])).toEqual([
      [5001, 'MNL Audio', 'member', false],
      [5003, 'MNL Lights', 'member', false],
    ]);
  });

  it('gives a team a campus and zone, from its Rock campus or the ministry root above it', async () => {
    as(VERA);
    db.GroupMembers.push({ Id: 9500, GroupId: 5004, PersonId: VERA, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
    const s = await scope();
    expect(s.teams.map((t) => [t.groupId, t.campus, t.timeZone])).toEqual([
      [5003, 'MNL', 'Asia/Manila'],
      [5004, 'MNL', 'Asia/Manila'],
    ]);
  });

  it('leaves out archived and inactive memberships and teams', async () => {
    db.GroupMembers.push(
      { Id: 9501, GroupId: 5002, PersonId: ANA, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 0, IsArchived: false },
      { Id: 9502, GroupId: 5004, PersonId: ANA, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: true },
      { Id: 9503, GroupId: 5006, PersonId: ANA, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false },
    );
    expect(ids(await scope())).toEqual([5001, 5003]);
  });

  it('has no teams for a person on none, and reports none', async () => {
    as(NORA);
    expect(await scope()).toMatchObject({ kind: 'none', teams: [], campuses: [], staffCampus: null });
  });

  it('is not widened by household ids in the session, or by edit access', async () => {
    as(NORA, { personIds: [NORA, ANA], rolesMap: { editor: ['1'] }, access: { campusIds: [1], runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] } });
    expect(ids(await scope())).toEqual([]);
  });
});

describe('getViewerScope: leaders', () => {
  it('reports kind leader, keeps the led flags, and does not look the leader up as staff', async () => {
    as(ME);
    db.GroupMembers.push({ Id: 9504, GroupId: 5007, PersonId: ME, GroupRoleId: 30, GroupTypeId: 28, GroupMemberStatus: 1, IsArchived: false });
    const s = await scope();
    expect(s).toMatchObject({ personId: ME, kind: 'leader', staffCampus: null });
    expect(s.teams.map((t) => [t.groupId, t.led, t.via])).toEqual([
      [5002, true, 'member'],
      [5001, true, 'member'],
      [5003, false, 'member'],
      [5004, true, 'member'],
    ]);
    expect(rock.callsTo('/Groups').some((c) => String(c.params.$filter).includes('GroupTypeId eq 28'))).toBe(false);
  });

  it('does not count a Captain, or a leader role on an inactive team, as leading', async () => {
    as(VERA);
    db.GroupMembers.push(
      { Id: 9505, GroupId: 5003, PersonId: VERA, GroupRoleId: 69, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false },
      { Id: 9506, GroupId: 5006, PersonId: VERA, GroupRoleId: 20, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false },
    );
    expect(await scope()).toMatchObject({ kind: 'member' });
  });
});

describe('getViewerScope: staff', () => {
  it('lists every active team at the staff member\'s own campus, and reports staff', async () => {
    as(ZED);
    const s = await scope();
    expect(s).toMatchObject({ kind: 'staff', staffCampus: 'MNL', campuses: ['MNL'] });
    // Audio, Lights, the uncampused team under the MNL root, and Hospitality. Not BNE teams, not the inactive team, not the campus root, not a GroupType 28 unit.
    expect(s.teams.map((t) => [t.groupId, t.via, t.led])).toEqual([
      [5001, 'staff', false],
      [5009, 'staff', false],
      [5003, 'staff', false],
      [5004, 'staff', false],
    ]);
  });

  it('puts a staff member\'s own team under member, and still adds the rest of the campus', async () => {
    as(ZED);
    db.GroupMembers.push({ Id: 9507, GroupId: 5009, PersonId: ZED, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
    const s = await scope();
    expect(s.teams.find((t) => t.groupId === 5009)).toMatchObject({ via: 'member' });
    expect(ids(s).sort()).toEqual([5001, 5003, 5004, 5009]);
  });

  it('reads a BNE staff member\'s own campus, not Manila\'s', async () => {
    as(SAM, { contact: { id: SAM, campusId: 2 } });
    const s = await scope();
    expect(s).toMatchObject({ kind: 'staff', staffCampus: 'BNE' });
    expect(ids(s).sort()).toEqual([5002, 5010, 5011]);
  });

  it('never lists a campus Ministry Teams root as a team, even when Rock gives the root a campus', async () => {
    db.Groups.find((g) => g.Id === 57)!.CampusId = 1;
    as(ZED);
    const s = await scope();
    expect(ids(s)).not.toContain(57);
    expect(await getViewerTeamGrid({ groupId: 57, ...DECEMBER })).toMatchObject({ ok: false, kind: 'not-found' });
  });

  it('never makes a volunteer staff, even on a team that shares the campus', async () => {
    as(VERA);
    const s = await scope();
    expect(s).toMatchObject({ kind: 'member', staffCampus: null });
    expect(ids(s)).toEqual([5003]);
  });

  it('gives no staff teams when the own campus is unknown', async () => {
    as(ZED, { contact: { id: ZED, campusId: null }, access: { campusIds: [], runsheetCampuses: [], runsheetEditCampuses: [] } });
    expect(await scope()).toMatchObject({ kind: 'none', teams: [], staffCampus: null });
  });

  it('uses the Org Chart staff campus as home when the primary campus is not a runsheet campus', async () => {
    as(ZED, { contact: { id: ZED, campusId: 5 }, access: { campusIds: [5], runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'], staffHomeCampus: 'MNL' } });
    expect(await scope()).toMatchObject({ kind: 'staff', staffCampus: 'MNL' });
  });

  it('gives nothing when the primary campus is not one of the staff campuses', async () => {
    as(ZED, { contact: { id: ZED, campusId: 2 } });
    expect(await scope()).toMatchObject({ kind: 'none', staffCampus: null });
  });

  it('does not count a switched-off Org Chart node as staff, in the list or for one team', async () => {
    as(ZED);
    db.Groups.find((g) => g.Id === 5007)!.IsActive = false;
    expect(await scope()).toMatchObject({ kind: 'none', staffCampus: null, teams: [] });
    expect(await getViewerTeamGrid({ groupId: 5001, ...DECEMBER })).toMatchObject({ ok: false, kind: 'not-found' });
  });

  it('keeps staff through an active node when another one is switched off', async () => {
    as(ZED);
    db.Groups.push({ Id: 5012, Name: 'MNL Old Desk', GroupTypeId: 28, CampusId: 1, ParentGroupId: 32893, IsActive: false });
    db.GroupMembers.push({ Id: 9508, GroupId: 5012, PersonId: ZED, GroupRoleId: 30, GroupTypeId: 28, GroupMemberStatus: 1, IsArchived: false });
    expect(await scope()).toMatchObject({ kind: 'staff', staffCampus: 'MNL' });
  });

  it.each([
    ['Org Chart node', ZED, 5007, undefined],
    ['Org Chart node', ZED, 5007, null],
    ['team', VERA, 5003, undefined],
    ['team', VERA, 5003, null],
  ])('fails the read when Rock does not say whether the %s is active (person %i, group %i, %s)', async (_kind, personId, groupId, IsActive) => {
    as(personId);
    db.Groups.find((g) => g.Id === groupId)!.IsActive = IsActive;
    expect(await getViewerScope()).toMatchObject({ ok: false, kind: 'read-failed' });
    expect(await getViewerTeamGrid({ groupId: 5003, ...DECEMBER })).toMatchObject({ ok: false, kind: 'read-failed' });
  });

  it('does not infer staff from a group name: an Org Chart node outside every campus root is not staff', async () => {
    as(TITLE);
    expect(await scope()).toMatchObject({ kind: 'none', staffCampus: null, teams: [] });
  });

  it('does not take staff from the session: a staff session with no Org Chart membership is not staff', async () => {
    as(NORA, { access: { campusIds: [1], runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'], staffHomeCampus: 'MNL' }, rolesMap: { editor: ['5007'] } });
    expect(await scope()).toMatchObject({ kind: 'none' });
  });
});

describe('getViewerScope: failures', () => {
  it('fails closed with a refusal naming the memberships call', async () => {
    installRock({ '/GroupMembers': 403 });
    expect(await getViewerScope()).toMatchObject({ ok: false, kind: 'refused', call: 'GET /GroupMembers', status: 403 });
  });

  it('fails closed when the groups cannot be read', async () => {
    installRock({ '/Groups': 401 });
    expect(await getViewerScope()).toMatchObject({ ok: false, kind: 'refused', call: 'GET /Groups', status: 401 });
  });

  it('refuses a staff member when the campus teams cannot be read, instead of showing only their own', async () => {
    as(ZED);
    rock = fakeRock(db, { faultWhen: [{ path: '/Groups', status: 403, when: (p) => String(p.$filter).includes('IsActive eq true') }] });
    mockGet.mockImplementation(rock.get as any);
    expect(await getViewerScope()).toMatchObject({ ok: false, kind: 'refused', call: 'GET /Groups' });
  });

  it('falls back to the known leader roles when Rock cannot answer, and says so', async () => {
    installRock({ '/GroupTypeRoles': 500 });
    const s = await scope();
    expect(s.usedLeaderRoleFallback).toBe(true);
    expect(s.degraded).toEqual([{ call: 'GET /GroupTypeRoles', status: null }]);
  });

  it('answers signed out and no person without reading Rock', async () => {
    mockSession.mockRejectedValue(new Error('FORBIDDEN'));
    expect(await getViewerScope()).toMatchObject({ ok: false, kind: 'signed-out' });
    mockSession.mockResolvedValue({ contact: { id: 0 } } as any);
    expect(await getViewerScope()).toMatchObject({ ok: false, kind: 'no-person' });
    expect(mockGet).not.toHaveBeenCalled();
  });
});

describe('getViewerTeamGrid', () => {
  it('gives a member their team\'s grid with initials and a photo flag on every person', async () => {
    db.People.find((p) => p.Id === ANA)!.PhotoId = 77;
    const result = await getViewerTeamGrid({ groupId: 5001, ...DECEMBER });
    if (!result.ok) throw new Error(JSON.stringify(result));
    const occupants = result.data.occurrences.flatMap((o) => o.cells.flatMap((c) => c.occupants));
    expect(occupants.length).toBeGreaterThan(0);
    expect(occupants.find((o) => o.personId === ANA)).toMatchObject({ name: 'Ana Reyes', initials: 'AR', hasPhoto: true });
    expect(occupants.find((o) => o.personId === BEN)).toMatchObject({ name: 'Ben Cruz', initials: 'BC', hasPhoto: false });
    expect(occupants.every((o) => typeof o.initials === 'string' && typeof o.hasPhoto === 'boolean')).toBe(true);
    // The flag is all that leaves: no photo id or Rock address is on the result.
    expect(JSON.stringify(result)).not.toMatch(/PhotoId|rock\.test|GetImage|\b77\b/);
  });

  it('is the same roster a leader reads', async () => {
    as(ME);
    const { getLeaderTeamGrid } = await import('@/server-actions/v3/roster/leader/read/leaderReadActions');
    const leader = await getLeaderTeamGrid({ groupId: 5001, ...DECEMBER });
    const viewer = await getViewerTeamGrid({ groupId: 5001, ...DECEMBER });
    if (!leader.ok || !viewer.ok) throw new Error('expected both grids');
    expect(viewer.data).toEqual(leader.data);
  });

  it('gives a staff member the grid of any team at their campus, and nothing outside it', async () => {
    as(ZED);
    expect((await getViewerTeamGrid({ groupId: 5001, ...DECEMBER })).ok).toBe(true);
    expect((await getViewerTeamGrid({ groupId: 5009, ...DECEMBER })).ok).toBe(true);
    for (const groupId of [5002, 5010, 5011, 5006, 57, 5005, 5007]) {
      expect(await getViewerTeamGrid({ groupId, ...DECEMBER })).toEqual({ ok: false, kind: 'not-found', error: 'That team was not found.' });
    }
  });

  it('checks one staff team with a single group read, not by listing the whole campus', async () => {
    as(ZED);
    await getViewerTeamGrid({ groupId: 5009, ...DECEMBER });
    expect(rock.callsTo('/Groups').some((c) => String(c.params.$filter).includes('IsActive eq true'))).toBe(false);
  });

  it('answers a team outside a member\'s teams exactly as it answers a team that does not exist', async () => {
    const outside = await getViewerTeamGrid({ groupId: 5002, ...DECEMBER });
    const missing = await getViewerTeamGrid({ groupId: 99999, ...DECEMBER });
    expect(outside).toEqual({ ok: false, kind: 'not-found', error: 'That team was not found.' });
    expect(missing).toEqual(outside);
  });

  it('reads nothing of a refused team beyond the access check', async () => {
    await getViewerTeamGrid({ groupId: 5002, ...DECEMBER });
    const paths = new Set(rock.calls.map((c) => c.path));
    for (const path of ['/GroupLocations', '/Schedules', '/AttendanceOccurrences', '/Attendances', '/People']) expect(paths.has(path)).toBe(false);
  });

  it('gives a leader their own teams but no campus-wide staff teams, even with an Org Chart row', async () => {
    as(ME);
    db.GroupMembers.push({ Id: 9508, GroupId: 5007, PersonId: ME, GroupRoleId: 30, GroupTypeId: 28, GroupMemberStatus: 1, IsArchived: false });
    expect((await getViewerTeamGrid({ groupId: 5001, ...DECEMBER })).ok).toBe(true);
    expect(await getViewerTeamGrid({ groupId: 5009, ...DECEMBER })).toMatchObject({ ok: false, kind: 'not-found' });
  });

  it('accepts any 6-week window, in the past or the future', async () => {
    for (const range of [
      { from: '2026-12-20', to: '2027-01-30' },
      { from: '2024-03-03', to: '2024-04-13' },
      { from: '2031-06-01', to: '2031-07-12' },
    ]) {
      expect((await getViewerTeamGrid({ groupId: 5001, ...range })).ok).toBe(true);
    }
  });

  it('validates the window with the leader rules and reads nothing when it is bad', async () => {
    for (const range of [
      { from: '2026-13-01', to: '2026-12-27' },
      { from: '2026-12-27', to: '2026-12-06' },
      { from: '2026-01-01', to: '2027-12-31' },
      { from: 'soon', to: 'later' },
    ]) {
      expect(await getViewerTeamGrid({ groupId: 5001, ...range })).toMatchObject({ ok: false, kind: 'invalid' });
    }
    expect(await getViewerTeamGrid({ groupId: -1, ...DECEMBER })).toMatchObject({ ok: false, kind: 'invalid' });
    expect(await getViewerTeamGrid({ groupId: 5001, ...DECEMBER, extra: 1 } as any)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('answers signed out, and a Rock refusal, with the same typed failures as the leader reads', async () => {
    installRock({ '/AttendanceOccurrences': 403 });
    expect(await getViewerTeamGrid({ groupId: 5001, ...DECEMBER })).toMatchObject({ ok: false, kind: 'refused', call: 'GET /AttendanceOccurrences' });
    mockSession.mockRejectedValue(new Error('FORBIDDEN'));
    expect(await getViewerTeamGrid({ groupId: 5001, ...DECEMBER })).toMatchObject({ ok: false, kind: 'signed-out' });
  });

  it('never selects contact data for the people it draws', async () => {
    await getViewerTeamGrid({ groupId: 5001, ...DECEMBER });
    const selects = rock.callsTo('/People').map((c) => String(c.params.$select));
    expect(selects.length).toBeGreaterThan(0);
    for (const select of selects) expect(select).not.toMatch(/Email|Phone|Birth|Address/);
  });
});
