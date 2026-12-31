import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { canEditRunsheetChannel, canViewRunsheetChannel } from '@/lib/runsheetChannelAccess';
import { rockResolveAccess } from '@/server-actions/internal/rockResolveAccess';
import { readRockObjectCache } from '@/server-actions/internal/rockObjectCache';

jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: jest.fn(async () => ({ hit: false })),
  writeRockObjectCache: jest.fn(async () => undefined),
}));
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({
  assertAuthenticated: jest.fn(async () => undefined),
}));
jest.mock('@/server-actions/internal/rockKidsSchedules', () => ({
  fetchKidsScheduleIds: jest.fn(async () => new Set<number>()),
}));

let leaderRoles: Array<Record<string, unknown>> | 'fail' = [{ Id: 19, IsLeader: false }, { Id: 69, IsLeader: true }, { Id: 75, IsLeader: true }];

type Membership = { GroupId: number; GroupRoleId: number; GroupTypeId: number };

const KIDS = 'MNL Kids Church // September 27, 2026 // 9AM';
const GROW = 'MNL Grow - Bible Essentials // September 29, 2026 // 7PM';
const SUNDAY = 'MNL Crowne // September 27, 2026 // 3PM';
const GROW_SCHEDULES = [{ id: 477, name: 'MNL Grow - Bible Essentials', iCalendarContent: '' }];

const GROUPS: Record<number, Array<Record<string, unknown>>> = {
  1: [{ Id: 32879, GroupTypeId: 1, Name: 'GLB | Dashboard Creator', ParentGroupId: null }],
  28: [
    { Id: 32893, GroupTypeId: 28, Name: 'Manila', ParentGroupId: null },
    { Id: 32894, GroupTypeId: 28, Name: 'MNL Pastors', ParentGroupId: 32893 },
  ],
  23: [
    { Id: 57, GroupTypeId: 23, Name: 'MNL', ParentGroupId: null },
    { Id: 19098, GroupTypeId: 23, Name: 'MNL Favor Kids Team', ParentGroupId: 57 },
    { Id: 19108, GroupTypeId: 23, Name: 'MNL Grow Team', ParentGroupId: 57 },
    { Id: 19150, GroupTypeId: 23, Name: 'MNL Grow Care', ParentGroupId: 19108 },
    { Id: 19190, GroupTypeId: 23, Name: 'MNL Kids Check-in', ParentGroupId: 19098 },
    { Id: 19109, GroupTypeId: 23, Name: 'MNL Events Team', ParentGroupId: 57 },
    { Id: 20001, GroupTypeId: 23, Name: 'MNL Production Team', ParentGroupId: 57 },
  ],
};

/** By type the groups above, by id every group asked about, active. */
function groupsFor(filter: string): unknown[] {
  const type = /GroupTypeId eq (\d+)/.exec(filter)?.[1];
  if (type) return GROUPS[Number(type)] ?? [];
  return [...filter.matchAll(/\bId eq (\d+)/g)].map(([, id]) => ({ Id: Number(id), IsActive: true }));
}

function respond(memberships: Membership[], path: string, url: URL): unknown {
  if (path === '/People') return [{ Id: 101, FirstName: 'Test', LastName: 'Person', Email: 'p@example.com', PrimaryCampusId: 1 }];
  if (path === '/GroupMembers') return memberships.map((m, i) => ({ Id: i + 1, GroupMemberStatus: '1', ...m }));
  if (path === '/Groups') return groupsFor(url.searchParams.get('$filter') || '');
  if (path === '/GroupTypeRoles') return leaderRoles === 'fail' ? [] : leaderRoles;
  return [];
}

async function resolveFor(memberships: Membership[]) {
  global.fetch = jest.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => JSON.stringify(respond(memberships, url.pathname.replace(/^\/api/, ''), url)),
    } as Response;
  });
  return rockResolveAccess([101]);
}

describe('rockResolveAccess feeds the Kids and Grow team check', () => {
  beforeEach(() => {
    leaderRoles = [{ Id: 19, IsLeader: false }, { Id: 69, IsLeader: true }, { Id: 75, IsLeader: true }];
    jest.mocked(readRockObjectCache).mockResolvedValue({ hit: false });
  });

  it.each<[string, Membership, boolean, boolean]>([
    ['a plain member of another Ministry Team', { GroupId: 20001, GroupRoleId: 19, GroupTypeId: 23 }, false, false],
    ['K1 Org Chart staff or pastor', { GroupId: 32894, GroupRoleId: 1, GroupTypeId: 28 }, true, true],
    ['K2 MNL Department Admin', { GroupId: 57919, GroupRoleId: 1, GroupTypeId: 28 }, true, true],
    ['K3 team leader of any Ministry Team (IsLeader role)', { GroupId: 20001, GroupRoleId: 75, GroupTypeId: 23 }, true, true],
    ['a Captain (role 69) of another team, though Rock marks it a leader', { GroupId: 20001, GroupRoleId: 69, GroupTypeId: 23 }, false, false],
    ['a Captain who is on the Kids team', { GroupId: 19190, GroupRoleId: 69, GroupTypeId: 23 }, true, false],
    ['a Captain who is on the Events Team', { GroupId: 19109, GroupRoleId: 69, GroupTypeId: 23 }, true, true],
    ['a Captain who is on the Grow team', { GroupId: 19150, GroupRoleId: 69, GroupTypeId: 23 }, false, true],
    ['GT plain member of the MNL Grow Team', { GroupId: 19108, GroupRoleId: 19, GroupTypeId: 23 }, false, true],
    ['GT member of a group under the Grow Team', { GroupId: 19150, GroupRoleId: 19, GroupTypeId: 23 }, false, true],
    ['K4 plain member of the Events Team', { GroupId: 19109, GroupRoleId: 19, GroupTypeId: 23 }, true, true],
    ['KT member of a group under the Kids team', { GroupId: 19190, GroupRoleId: 19, GroupTypeId: 23 }, true, false],
    ['G global edit group', { GroupId: 32879, GroupRoleId: 1, GroupTypeId: 1 }, true, true],
  ])('%s', async (_who, membership, seesKids, seesGrow) => {
    const result = await resolveFor([membership]);
    const session = { contact: result.contact, rolesMap: result.rolesMap, access: result.access };
    expect(canViewRunsheetChannel(session, KIDS, GROW_SCHEDULES)).toBe(seesKids);
    expect(canViewRunsheetChannel(session, GROW, GROW_SCHEDULES)).toBe(seesGrow);
    // Sunday stays open to every Ministry Team member and to staff.
    expect(canViewRunsheetChannel(session, SUNDAY, GROW_SCHEDULES)).toBe(true);
  });

  it('refuses a Captain of another team Kids and Grow when the leader lookup fails too', async () => {
    leaderRoles = 'fail';
    const captain = await resolveFor([{ GroupId: 20001, GroupRoleId: 69, GroupTypeId: 23 }]);
    const session = { contact: captain.contact, rolesMap: captain.rolesMap, access: captain.access };
    expect(canViewRunsheetChannel(session, KIDS, GROW_SCHEDULES)).toBe(false);
    expect(canViewRunsheetChannel(session, GROW, GROW_SCHEDULES)).toBe(false);
    expect(canViewRunsheetChannel(session, SUNDAY, GROW_SCHEDULES)).toBe(true);
    // The fallback list still keeps real leaders.
    const unitHead = await resolveFor([{ GroupId: 20001, GroupRoleId: 55, GroupTypeId: 23 }]);
    expect(canViewRunsheetChannel({ contact: unitHead.contact, rolesMap: unitHead.rolesMap, access: unitHead.access }, KIDS, GROW_SCHEDULES)).toBe(true);
  });

  it('puts the Grow team in growTeamCampuses only, with no edit right and no Kids runsheet', async () => {
    const result = await resolveFor([{ GroupId: 19150, GroupRoleId: 19, GroupTypeId: 23 }]);
    expect(result.access.growTeamCampuses).toEqual(['MNL']);
    expect(result.access.kidsTeamCampuses).toEqual([]);
    expect(result.access.teamRunsheetCampuses).toEqual([]);
    expect(result.access.runsheetEditCampuses).toEqual([]);
    const session = { contact: result.contact, rolesMap: result.rolesMap, access: result.access };
    expect(canEditRunsheetChannel(session, GROW, GROW_SCHEDULES)).toBe(false);
    expect(canViewRunsheetChannel(session, KIDS, GROW_SCHEDULES)).toBe(false);
  });

  it('puts the Kids team in kidsTeamCampuses only, and never lets it edit', async () => {
    const result = await resolveFor([{ GroupId: 19190, GroupRoleId: 19, GroupTypeId: 23 }]);
    expect(result.access.kidsTeamCampuses).toEqual(['MNL']);
    expect(result.access.teamRunsheetCampuses).toEqual([]);
    expect(result.access.runsheetEditCampuses).toEqual([]);
    expect(canEditRunsheetChannel({ contact: result.contact, rolesMap: result.rolesMap, access: result.access }, KIDS, GROW_SCHEDULES)).toBe(false);
  });

  it('reads the groups once per type, with no extra Rock call for the Kids team', async () => {
    await resolveFor([{ GroupId: 19190, GroupRoleId: 19, GroupTypeId: 23 }]);
    const urls = jest.mocked(global.fetch).mock.calls.map(([input]) => new URL(String(input)));
    const groupReads = urls.filter((u) => u.pathname.endsWith('/Groups') && /GroupTypeId eq 23/.test(u.searchParams.get('$filter') || ''));
    expect(groupReads).toHaveLength(1);
  });
});
