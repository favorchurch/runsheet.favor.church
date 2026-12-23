import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { RockHttpError, rockGet } from '@/server-actions/internal/rockFetch';
import { clearRosterScheduleMapCache } from '@/server-actions/internal/rockRosterQueries';
import { rockGetRosterAssignments } from '@/server-actions/rockGetRosterAssignments';
import { getKeyRoleTeam } from '@/server-actions/v3/keyRoles/getKeyRoleTeam';
import { clearPhotoPlaces } from '@/server-actions/v3/roster/photo/placeCache';
import { GET } from './route';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  rockPost: jest.fn(),
  rockPut: jest.fn(),
  RockHttpError: class extends Error {
    constructor(public readonly status: number, message: string) {
      super(message);
    }
  },
}));
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const mockSession = jest.mocked(getRockSession);
const mockGet = jest.mocked(rockGet);
const mockFetch = jest.fn<typeof fetch>();

const session = (campus: string, role: 'editor' | 'viewer', personId = 1) =>
  ({
    personId,
    contact: { id: personId, fullName: 'Test Person' },
    rolesMap: { [role]: ['7001'] },
    access: { runsheetCampuses: [campus], ...(role === 'editor' ? { runsheetEditCampuses: [campus] } : {}) },
  }) as any;

const MNL_CHANNEL = 10;
const BNE_CHANNEL = 12;
const CHANNELS: Record<number, string> = {
  [MNL_CHANNEL]: 'MNL Crowne // December 27, 2099 // 3PM',
  [BNE_CHANNEL]: 'BNE Brisbane // December 27, 2099 // 9AM',
};
const DIRECTOR = 'Service Director'; // group 19100, location 475
/** 10 is on the role, 20 and 30 are only on its team, 77 is on neither (a guest found by search). */
const ON_ROLE = 10;
const TEAM_ONLY = 20;
const NO_PHOTO = 30;
const GUEST = 77;

let attendances: any[];
let groupMembers: any[];
let photos: Record<number, number>;

const ids = (filter: string, property: string) =>
  [...filter.matchAll(new RegExp(`\\b${property} eq (\\d+)`, 'g'))].map((m) => Number(m[1]));

function fakeRockGet(path: string, params?: Record<string, any>): any {
  const filter: string = params?.$filter ?? '';
  const channel = /^\/ContentChannels\/(\d+)$/.exec(path);
  if (channel) {
    const name = CHANNELS[Number(channel[1])];
    return name ? { Id: Number(channel[1]), Name: name, ContentChannelTypeId: 13 } : null;
  }
  switch (path) {
    case '/GroupLocations':
      return ids(filter, 'GroupId')[0] === 19100 ? [{ GroupId: 19100, LocationId: 475, Schedules: [{ Id: 565, Name: 'MNL Crowne 3PM' }] }] : [];
    case '/AttendanceOccurrences':
      return ids(filter, 'LocationId').includes(475) ? [{ Id: 100, GroupId: 19100, LocationId: 475 }] : [];
    case '/Attendances':
      return attendances.filter((a) => ids(filter, 'OccurrenceId').includes(a.OccurrenceId));
    case '/PersonAlias':
      return ids(filter, 'Id').map((id) => ({ Id: id, PersonId: id / 500 }));
    case '/People':
      return ids(filter, 'Id').map((id) => ({ Id: id, NickName: 'Person', LastName: String(id), RecordStatusValueId: 3, PhotoId: photos[id] ?? null }));
    case '/GroupMembers':
      return groupMembers.filter((m) => m.GroupId === ids(filter, 'GroupId')[0] && m.Id > Number(/Id gt (\d+)/.exec(filter)?.[1] ?? 0));
    default:
      throw new Error(`unexpected Rock GET ${path}`);
  }
}

const url = (channelId: unknown, personId: unknown, role?: string) =>
  new Request(
    `https://runsheet.test/api/v3/keyRoles/photo?channelId=${channelId}&personId=${personId}${role === undefined ? '' : `&role=${encodeURIComponent(role)}`}`,
  );
const request = (channelId: unknown, personId: unknown, role?: string) => GET(url(channelId, personId, role));
const reads = (path: string) => mockGet.mock.calls.filter(([called]) => called === path).length;

beforeEach(() => {
  jest.resetAllMocks();
  clearRosterScheduleMapCache();
  clearPhotoPlaces();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  photos = { [ON_ROLE]: 9010, [TEAM_ONLY]: 9020, [GUEST]: 9077 };
  attendances = [{ Id: 55, OccurrenceId: 100, RSVP: 1, PersonAliasId: ON_ROLE * 500, RequestedToAttend: true }];
  groupMembers = [ON_ROLE, TEAM_ONLY, NO_PHOTO].map((PersonId, i) => ({ Id: i + 1, GroupId: 19100, PersonId, GroupMemberStatus: 1, IsArchived: false }));
  mockSession.mockResolvedValue(session('MNL', 'editor'));
  mockGet.mockImplementation(async (path: string, params?: any) => fakeRockGet(path, params));
  mockFetch.mockImplementation(async () => new Response(new Uint8Array([0xff, 0xd8]), { status: 200, headers: { 'content-type': 'image/jpeg' } }));
  globalThis.fetch = mockFetch as any;
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function expectNotFound(res: Response) {
  expect(res.status).toBe(404);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(await res.text()).toBe('');
  expect(mockFetch).not.toHaveBeenCalled();
}

/** A refusal after an allowed request in the same test: the picture is not fetched again. */
async function expectNotFoundAfter(ask: () => Promise<Response>) {
  mockFetch.mockClear();
  await expectNotFound(await ask());
}

describe('key roles photo route', () => {
  it('is the empty 404 for someone of another campus asking about this service, with or without the role', async () => {
    for (const role of ['editor', 'viewer'] as const) {
      mockSession.mockResolvedValue(session('BNE', role, role === 'editor' ? 2 : 3));
      await expectNotFound(await request(MNL_CHANNEL, ON_ROLE));
      await expectNotFound(await request(MNL_CHANNEL, ON_ROLE, DIRECTOR));
      await expectNotFound(await request(MNL_CHANNEL, TEAM_ONLY, DIRECTOR));
    }
  });

  it('still shows a person on the role when the role team cannot be read', async () => {
    mockGet.mockImplementation(async (path: string, params?: any) => {
      if (path === '/GroupMembers') throw new RockHttpError(500, 'down');
      return fakeRockGet(path, params);
    });
    expect((await request(MNL_CHANNEL, ON_ROLE, DIRECTOR)).status).toBe(200);
    await expectNotFoundAfter(() => request(MNL_CHANNEL, TEAM_ONLY, DIRECTOR));
  });

  it('answers only for the place it checked: a warm check says nothing about another role or service', async () => {
    expect((await request(MNL_CHANNEL, TEAM_ONLY, DIRECTOR)).status).toBe(200);
    await expectNotFoundAfter(() => request(MNL_CHANNEL, TEAM_ONLY, 'Security Lead'));
    expect((await request(MNL_CHANNEL, ON_ROLE)).status).toBe(200);
    await expectNotFoundAfter(() => request(BNE_CHANNEL, ON_ROLE));
  });

  it('relays the photo of a person on a linked role to anyone who can open the service', async () => {
    mockSession.mockResolvedValue(session('MNL', 'viewer'));
    const res = await request(MNL_CHANNEL, ON_ROLE);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, max-age=900');
    expect((mockFetch.mock.calls[0] as any[])[0]).toContain('GetImage.ashx?id=9010&');
    const headers = [...res.headers.entries()].map(([k, v]) => `${k}: ${v}`).join('\n');
    expect(headers).not.toMatch(/rock\.test|test-rock-api-key|GetImage|9010/);
  });

  it('relays a team member\'s photo to an editor naming the role', async () => {
    expect((await request(MNL_CHANNEL, TEAM_ONLY, DIRECTOR)).status).toBe(200);
  });

  it('is the empty 404 for a viewer asking for a picker-only person, with or without the role', async () => {
    mockSession.mockResolvedValue(session('MNL', 'viewer'));
    await expectNotFound(await request(MNL_CHANNEL, TEAM_ONLY));
    await expectNotFound(await request(MNL_CHANNEL, TEAM_ONLY, DIRECTOR));
  });

  it('is the empty 404 for a wrong or unreadable service, and for another role\'s team', async () => {
    await expectNotFound(await request(99999, ON_ROLE));
    await expectNotFound(await request(BNE_CHANNEL, ON_ROLE));
    await expectNotFound(await request(MNL_CHANNEL, TEAM_ONLY, 'Security Lead'));
  });

  it('is the empty 404 for a person who is neither on a role nor on its team, or has no photo', async () => {
    await expectNotFound(await request(MNL_CHANNEL, GUEST));
    await expectNotFound(await request(MNL_CHANNEL, GUEST, DIRECTOR));
    await expectNotFound(await request(MNL_CHANNEL, NO_PHOTO, DIRECTOR));
  });

  it('shows a guest who is on the service\'s key role under that rule', async () => {
    attendances.push({ Id: 56, OccurrenceId: 100, RSVP: 1, PersonAliasId: GUEST * 500, RequestedToAttend: true });
    expect((await request(MNL_CHANNEL, GUEST, DIRECTOR)).status).toBe(200);
  });

  it('gives the role picker no photo flag for a person it did not read from the team or the role', async () => {
    const team = await getKeyRoleTeam({ channelId: MNL_CHANNEL, roleTitle: `Roster: ${DIRECTOR}` });
    if (team.status !== 'ok') throw new Error(JSON.stringify(team));
    expect(team.members.map((m) => [m.personId, m.hasPhoto])).toEqual(
      expect.arrayContaining([[ON_ROLE, true], [TEAM_ONLY, true], [NO_PHOTO, false]]),
    );
    expect([...team.members, ...team.onRole].some((m) => m.personId === GUEST)).toBe(false);
  });

  it('is 401 signed out, without reading Rock', async () => {
    mockSession.mockRejectedValue(new Error('FORBIDDEN'));
    expect((await request(MNL_CHANNEL, ON_ROLE)).status).toBe(401);
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('is 400 for bad ids or a role that is not a key role, before reading anything', async () => {
    for (const res of [await request('', ON_ROLE), await request(MNL_CHANNEL, 0), await request(MNL_CHANNEL, ON_ROLE, 'Coffee'), await request(MNL_CHANNEL, ON_ROLE, '')]) {
      expect(res.status).toBe(400);
    }
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('checks the service once for a screen of pictures, and one team once for a role picker', async () => {
    const roles = await Promise.all(Array.from({ length: 20 }, () => request(MNL_CHANNEL, ON_ROLE)));
    expect(roles.every((r) => r.status === 200)).toBe(true);
    expect(reads('/Attendances')).toBe(1);
    mockGet.mockClear();
    const team = await Promise.all(Array.from({ length: 20 }, (_, i) => request(MNL_CHANNEL, i % 2 ? ON_ROLE : TEAM_ONLY, DIRECTOR)));
    expect(team.every((r) => r.status === 200)).toBe(true);
    expect(reads('/GroupMembers')).toBeLessThanOrEqual(2);
  });

  it('sees a person added to the role since the check', async () => {
    expect((await request(MNL_CHANNEL, ON_ROLE)).status).toBe(200);
    attendances.push({ Id: 56, OccurrenceId: 100, RSVP: 1, PersonAliasId: TEAM_ONLY * 500, RequestedToAttend: true });
    expect((await request(MNL_CHANNEL, TEAM_ONLY)).status).toBe(200);
  });

  it('never shares a check across people', async () => {
    expect((await request(MNL_CHANNEL, TEAM_ONLY, DIRECTOR)).status).toBe(200);
    mockSession.mockResolvedValue(session('MNL', 'viewer', 2));
    mockFetch.mockClear();
    await expectNotFound(await request(MNL_CHANNEL, TEAM_ONLY, DIRECTOR));
  });

  it('keeps no photo id or Rock address in page data, and logs neither when Rock refuses', async () => {
    const data = JSON.stringify([await rockGetRosterAssignments(CHANNELS[MNL_CHANNEL]), await getKeyRoleTeam({ channelId: MNL_CHANNEL, roleTitle: `Roster: ${DIRECTOR}` })]);
    expect(data).toContain('"hasPhoto":true');
    expect(data).not.toMatch(/PhotoId|rock\.test|test-rock-api-key|GetImage|9010|9020/);

    mockGet.mockImplementation(async (path: string, params?: any) => {
      if (path === '/Attendances') throw new RockHttpError(403, 'Rock API error: 403');
      return fakeRockGet(path, params);
    });
    await expectNotFound(await request(MNL_CHANNEL, ON_ROLE));
    const logged = JSON.stringify([...(console.error as jest.Mock).mock.calls, ...(console.warn as jest.Mock).mock.calls]);
    expect(logged).not.toMatch(/rock\.test|test-rock-api-key|GetImage|9010/);
  });
});
