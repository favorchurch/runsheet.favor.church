import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fakeRock, type FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { ANA, BEN, CARA, GUS, ME, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { clearPhotoPlaces } from '@/server-actions/v3/roster/photo/placeCache';
import { MAX_PHOTO_BYTES, isOnTeamGrid } from '@/server-actions/v3/roster/viewer/viewerPhoto';
import { NORA, VERA, ZED, withViewers } from '@/server-actions/v3/roster/viewer/viewerWorld.testkit';
import { GET } from './route';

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
const mockFetch = jest.fn<typeof fetch>();

let db: FakeDb;

const as = (personId: number, overrides: Record<string, unknown> = {}) => mockSession.mockResolvedValue(leaderSession(personId, overrides));
const request = (groupId: unknown, personId: unknown) =>
  GET(new Request(`https://runsheet.test/api/v3/roster/photo?groupId=${groupId}&personId=${personId}`));
const TEAM = { groupId: 5001, name: 'MNL Audio', campus: 'MNL', timeZone: 'Asia/Manila' } as const;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const jpeg = (init: ResponseInit = {}) => new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' }, ...init });

beforeEach(() => {
  clearLeaderRefusedLookupsForTests();
  clearPhotoPlaces();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = withViewers(leaderWorld());
  db.People.find((p) => p.Id === ANA)!.PhotoId = 4101;
  db.People.find((p) => p.Id === BEN)!.PhotoId = 4102;
  mockGet.mockImplementation(fakeRock(db).get as any);
  mockFetch.mockImplementation(async () => jpeg());
  globalThis.fetch = mockFetch as any;
  as(VERA);
  db.GroupMembers.push({ Id: 9600, GroupId: 5001, PersonId: VERA, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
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

describe('photo route: allowed', () => {
  it('relays the photo to a member for a person on their team grid, private and image only', async () => {
    const res = await request(5001, ANA);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toMatch(/^private\b/);
    expect(res.headers.get('cache-control')).not.toMatch(/public|s-maxage/);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
  });

  it('asks Rock for exactly that person\'s photo, server side, with no key and no redirect following', async () => {
    await request(5001, ANA);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://rock.test.invalid/GetImage.ashx?id=4101&width=96&height=96&mode=crop');
    expect(init.redirect).toBe('manual');
    expect(JSON.stringify(init.headers ?? {})).not.toMatch(/test-rock-api-key|Authorization/i);
  });

  it('answers a staff member for any person on a grid of a team at their campus', async () => {
    as(ZED);
    expect((await request(5001, BEN)).status).toBe(200);
  });

  it('finds a person whose team assignments are older than a long run of services on other teams', async () => {
    // Fifteen newer occurrences of another team, so the matching one sits past the first batch.
    for (let i = 0; i < 15; i++) {
      const id = 9100 + i;
      db.AttendanceOccurrences.push({ Id: id, GroupId: 5003, LocationId: 1005, ScheduleId: 557, OccurrenceDate: '2026-12-06T00:00:00' });
      db.Attendances.push({ Id: 99200 + i, OccurrenceId: id, PersonAliasId: ANA * 10, RSVP: 1, RequestedToAttend: true, ScheduledToAttend: true, StartDateTime: '2026-12-06T00:00:00' });
    }
    expect(await isOnTeamGrid(TEAM, ANA)).toBe(true);
    const groups = (mockGet.mock.calls as any[]).filter(([path]) => path === '/AttendanceOccurrences').map(([, p]) => String(p.$filter));
    expect(groups.length).toBeGreaterThan(1);
    expect(groups.every((f) => f.includes('GroupId eq 5001'))).toBe(true);
  });

  it('stops after the first batch that holds the team, instead of reading every occurrence', async () => {
    for (let i = 0; i < 40; i++) {
      const id = 100 + i;
      db.AttendanceOccurrences.push({ Id: id, GroupId: 5003, LocationId: 1005, ScheduleId: 557, OccurrenceDate: '2025-12-06T00:00:00' });
      db.Attendances.push({ Id: 99300 + i, OccurrenceId: id, PersonAliasId: ANA * 10, RSVP: 1, RequestedToAttend: true, ScheduledToAttend: true, StartDateTime: '2025-12-06T00:00:00' });
    }
    expect(await isOnTeamGrid(TEAM, ANA)).toBe(true);
    expect((mockGet.mock.calls as any[]).filter(([path]) => path === '/AttendanceOccurrences')).toHaveLength(1);
  });

  it('answers for a person who only declined, since the grid draws them', async () => {
    expect((await request(5001, CARA)).status).toBe(404); // Cara declined but has no photo
    db.People.find((p) => p.Id === CARA)!.PhotoId = 4103;
    expect((await request(5001, CARA)).status).toBe(200);
  });

  it('answers for a person on the grid outside the window asked for, by the grid rule', async () => {
    const from = (date: string) => GET(new Request(`https://runsheet.test/api/v3/roster/photo?groupId=5001&personId=${ANA}&from=${date}`));
    expect((await from('2026-12-06')).status).toBe(200);
    expect((await from('2027-08-01')).status).toBe(200);  });

  it('is 400 for a window date that is not a real day, before reading anything', async () => {
    for (const from of ['soon', '2026-13-40', '2026-12-06T00:00', '']) {
      const res = await GET(new Request(`https://runsheet.test/api/v3/roster/photo?groupId=5001&personId=${ANA}&from=${from}`));
      expect(res.status).toBe(400);
    }
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('never puts the Rock key, host or photo id in what the browser gets', async () => {
    const res = await request(5001, ANA);
    const all = [...res.headers.entries()].map(([k, v]) => `${k}: ${v}`).join('\n');
    expect(all).not.toMatch(/rock\.test|test-rock-api-key|GetImage|4101/);
  });
});

describe('photo route: refused', () => {
  it('is 401 when signed out, without reading Rock', async () => {
    mockSession.mockRejectedValue(new Error('FORBIDDEN'));
    const res = await request(5001, ANA);
    expect(res.status).toBe(401);
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('is 403 when the sign-in has no Rock person', async () => {
    mockSession.mockResolvedValue({ contact: { id: 0 } } as any);
    expect((await request(5001, ANA)).status).toBe(403);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('is 404 for a team the person may not read, the same as a team that does not exist', async () => {
    const outside = await request(5002, GUS);
    expect(outside.status).toBe(404);
    const missing = await request(99999, ANA);
    expect(missing.status).toBe(404);
    expect(await outside.text()).toBe(await missing.text());
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('is 404 for a person with no team, no staff node and nothing to read', async () => {
    as(NORA);
    await expectNotFound(await request(5001, ANA));
  });

  it('is 404 for a person who is not on that team\'s grid, even a member of it, or one with a photo elsewhere', async () => {
    // Vera is a member but nobody scheduled her, and Gus is scheduled on BNE only.
    db.People.find((p) => p.Id === VERA)!.PhotoId = 4200;
    db.People.find((p) => p.Id === GUS)!.PhotoId = 4201;
    await expectNotFound(await request(5001, VERA));
    await expectNotFound(await request(5001, GUS));
    await expectNotFound(await request(5001, 999999));
  });

  it('is 404 for a person assigned only where the grid draws no cell: a day the schedule does not run, an unwired schedule or position', async () => {
    // Vera is a member nobody scheduled on a drawn service. Each row below is live, yet on no cell of the 5001 grid.
    db.People.find((p) => p.Id === VERA)!.PhotoId = 4400;
    const alias = VERA * 10;
    if (!db.PersonAlias.some((a) => a.Id === alias)) db.PersonAlias.push({ Id: alias, PersonId: VERA });
    const rows: [number, number, number, string][] = [
      [9901, 1001, 557, '2026-12-08'], // schedule 557 runs on Sundays; Dec 8 is a Tuesday
      [9902, 1001, 99999, '2026-12-06'], // a schedule no 5001 position runs
      [9903, 1003, 557, '2026-12-06'], // a location that is not a 5001 position
    ];
    for (const [id, locationId, scheduleId, date] of rows) {
      db.AttendanceOccurrences.push({ Id: id, GroupId: 5001, LocationId: locationId, ScheduleId: scheduleId, OccurrenceDate: `${date}T00:00:00` });
      db.Attendances.push({ Id: id * 10, OccurrenceId: id, PersonAliasId: alias, RSVP: 1, RequestedToAttend: true, ScheduledToAttend: true, StartDateTime: `${date}T00:00:00` });
    }
    await expectNotFound(await request(5001, VERA));
    // The same person on a drawn cell is answered, so the refusal above is the cell rule and nothing else.
    db.AttendanceOccurrences.push({ Id: 9904, GroupId: 5001, LocationId: 1001, ScheduleId: 557, OccurrenceDate: '2026-12-20T00:00:00' });
    db.Attendances.push({ Id: 99040, OccurrenceId: 9904, PersonAliasId: alias, RSVP: 1, RequestedToAttend: true, ScheduledToAttend: true, StartDateTime: '2026-12-20T00:00:00' });
    expect((await request(5001, VERA)).status).toBe(200);
  });

  it('is 404 for a person whose only row on the team was removed', async () => {
    db.People.find((p) => p.Id === 202)!.PhotoId = 4300;
    db.Attendances.push({ Id: 99100, OccurrenceId: 9001, PersonAliasId: 2020, RSVP: 3, RequestedToAttend: false, ScheduledToAttend: false, StartDateTime: '2026-12-06T00:00:00' });
    await expectNotFound(await request(5001, 202));
  });

  it('does not use a staff row on the session or edit rights to widen what is readable', async () => {
    as(NORA, { rolesMap: { editor: ['1'] }, access: { campusIds: [1], runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'], staffHomeCampus: 'MNL' } });
    await expectNotFound(await request(5001, ANA));
  });

  it('is 400 for ids that are missing, not whole numbers, or too long, before reading anything', async () => {
    for (const [g, p] of [['', ANA], [5001, ''], ['abc', ANA], [5001, '1e3'], [-5, ANA], [5001, 0], ['5001', '12345678901'], ['1.5', ANA]] as const) {
      const res = await request(g, p);
      expect(res.status).toBe(400);
    }
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('photo route: missing or refused photo', () => {
  it('is 404 when Rock holds no photo for the person, without calling the image handler', async () => {
    db.People.find((p) => p.Id === ANA)!.PhotoId = null;
    await expectNotFound(await request(5001, ANA));
  });

  it('is 404 when Rock refuses the image, so the grid shows initials', async () => {
    for (const status of [401, 403, 404, 500, 302]) {
      mockFetch.mockImplementationOnce(async () => new Response('no', { status }));
      const res = await request(5001, ANA);
      expect(res.status).toBe(404);
      expect(await res.text()).toBe('');
    }
  });

  it('is 404 when Rock answers 200 with an HTML page, SVG or an empty body', async () => {
    mockFetch.mockImplementationOnce(async () => new Response('<html>Log in</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    expect((await request(5001, ANA)).status).toBe(404);
    mockFetch.mockImplementationOnce(async () => new Response('<svg onload=alert(1)/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } }));
    expect((await request(5001, ANA)).status).toBe(404);
    mockFetch.mockImplementationOnce(async () => new Response(new Uint8Array(0), { status: 200, headers: { 'content-type': 'image/png' } }));
    expect((await request(5001, ANA)).status).toBe(404);
  });

  it('is 404 for an oversize image', async () => {
    mockFetch.mockImplementationOnce(async () => new Response(new Uint8Array(MAX_PHOTO_BYTES + 1), { status: 200, headers: { 'content-type': 'image/jpeg' } }));
    expect((await request(5001, ANA)).status).toBe(404);
  });

  it('is 404 when the image call fails or times out, and logs nothing that names Rock', async () => {
    mockFetch.mockImplementationOnce(async () => {
      throw new TypeError('fetch failed: https://rock.test.invalid/GetImage.ashx?id=4101');
    });
    const res = await request(5001, ANA);
    expect(res.status).toBe(404);
    const logged = JSON.stringify((console.error as jest.Mock).mock.calls);
    expect(logged).not.toMatch(/rock\.test|GetImage|4101/);
  });

  it('is 404, not an error page, when Rock refuses the reads behind the check', async () => {
    mockGet.mockImplementation(fakeRock(db, { faults: { '/Attendances': 403 } }).get as any);
    await expectNotFound(await request(5001, ANA));
    expect(JSON.stringify((console.error as jest.Mock).mock.calls)).not.toMatch(/rock\.test|GetImage/);
  });
});

describe('photo route: a leader', () => {
  it('may read their own team\'s photos too', async () => {
    as(ME);
    expect((await request(5001, ANA)).status).toBe(200);
  });
});
