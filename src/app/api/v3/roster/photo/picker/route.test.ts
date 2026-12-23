import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fakeRock, type FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { ANA, BEN, GUS, ME, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { clearPhotoPlaces } from '@/server-actions/v3/roster/photo/placeCache';
import { NORA, VERA, withViewers } from '@/server-actions/v3/roster/viewer/viewerWorld.testkit';
import { GET as gridPhoto } from '../route';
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

const as = (personId: number) => mockSession.mockResolvedValue(leaderSession(personId));
const url = (groupId: unknown, personId: unknown) =>
  new Request(`https://runsheet.test/api/v3/roster/photo/picker?groupId=${groupId}&personId=${personId}`);
const request = (groupId: unknown, personId: unknown) => GET(url(groupId, personId));
const reads = (path: string) => (mockGet.mock.calls as any[]).filter(([called]) => called === path).length;
const guest = (personId: number) => db.GroupMembers.every((m) => m.GroupId !== 5001 || m.PersonId !== personId);

beforeEach(() => {
  clearLeaderRefusedLookupsForTests();
  clearPhotoPlaces();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = withViewers(leaderWorld());
  db.People.find((p) => p.Id === ANA)!.PhotoId = 4101;
  db.People.find((p) => p.Id === BEN)!.PhotoId = 4102;
  db.People.find((p) => p.Id === GUS)!.PhotoId = 4201;
  db.GroupMembers.push({ Id: 9600, GroupId: 5001, PersonId: VERA, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
  mockGet.mockImplementation(fakeRock(db).get as any);
  mockFetch.mockImplementation(async () => new Response(new Uint8Array([0xff, 0xd8]), { status: 200, headers: { 'content-type': 'image/jpeg' } }));
  globalThis.fetch = mockFetch as any;
  as(ME);
  // The team grid's window is read from today, so today is fixed to the month of the sample world.
  jest.useFakeTimers({ now: new Date('2026-12-14T00:00:00Z'), advanceTimers: true });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function expectNotFound(res: Response) {
  expect(res.status).toBe(404);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(await res.text()).toBe('');
  expect(mockFetch).not.toHaveBeenCalled();
}

describe('picker photo route', () => {
  it('relays the photo of an active member of a team the person leads, private and with nothing of Rock in it', async () => {
    const res = await request(5001, ANA);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, max-age=900');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const headers = [...res.headers.entries()].map(([k, v]) => `${k}: ${v}`).join('\n');
    expect(headers).not.toMatch(/rock\.test|test-rock-api-key|GetImage|4101/);
    expect((mockFetch.mock.calls[0] as any[])[0]).toContain('GetImage.ashx?id=4101&');
  });

  it('is the empty 404 for a team that is not theirs to lead, or does not exist', async () => {
    await expectNotFound(await request(5003, ANA)); // ME is only a member of MNL Lights
    await expectNotFound(await request(99999, ANA));
  });

  it('is the empty 404 for a person who is not an active member of that team, or has no photo', async () => {
    await expectNotFound(await request(5001, GUS)); // another team
    await expectNotFound(await request(5001, 999999));
    db.People.find((p) => p.Id === ANA)!.IsDeceased = true;
    clearPhotoPlaces();
    await expectNotFound(await request(5001, ANA));
    await expectNotFound(await request(5001, VERA)); // a member with no photo
  });

  it('is the empty 404 for a member who only views the team, on either route, for a picker-only person', async () => {
    as(VERA);
    db.People.find((p) => p.Id === NORA)!.PhotoId = 4500;
    db.GroupMembers.push({ Id: 9601, GroupId: 5001, PersonId: NORA, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
    await expectNotFound(await request(5001, NORA));
    await expectNotFound(await gridPhoto(url(5001, NORA)));
  });

  it('is 401 signed out, without reading Rock', async () => {
    mockSession.mockRejectedValue(new Error('FORBIDDEN'));
    expect((await request(5001, ANA)).status).toBe(401);
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('is 400 for ids that are not positive whole numbers, before reading anything', async () => {
    for (const [g, p] of [['', ANA], [5001, ''], ['abc', ANA], [5001, 0]] as const) expect((await request(g, p)).status).toBe(400);
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('logs nothing that names Rock or the photo when Rock refuses', async () => {
    mockGet.mockImplementation(fakeRock(db, { faults: { '/GroupMembers': 403 } }).get as any);
    await expectNotFound(await request(5001, ANA));
    const logged = JSON.stringify([...(console.error as jest.Mock).mock.calls, ...(console.warn as jest.Mock).mock.calls]);
    expect(logged).not.toMatch(/rock\.test|test-rock-api-key|GetImage|4101/);
  });
});

describe('picker photo route: what a failure logs', () => {
  it('logs the kind of a failure and nothing from its message', async () => {
    const rock = fakeRock(db).get as any;
    mockGet.mockImplementation((async (path: string, params?: Record<string, unknown>) => {
      if (path === '/People') throw new TypeError('GET https://rock.test/GetImage.ashx?id=4101 refused for test-rock-api-key');
      return rock(path, params);
    }) as any);
    await expectNotFound(await request(5001, ANA));
    const logged = [...(console.error as jest.Mock).mock.calls, ...(console.warn as jest.Mock).mock.calls]
      .flat()
      .map((arg) => (arg instanceof Error ? `${arg.message}${arg.stack}` : String(arg)))
      .join(' ');
    expect(logged).toContain('photo failed');
    expect(logged).not.toMatch(/rock\.test|test-rock-api-key|GetImage|4101/);
  });
});

describe('picker search: guests', () => {
  it('marks a guest found by search as having no photo, and the route refuses them', async () => {
    expect(guest(GUS)).toBe(true);
    const result = await searchLeaderPicker({ groupId: 5001, locationId: 1001, scheduleId: 557, date: '2026-12-06', query: 'gus' });
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.data.candidates.find((c) => c.personId === GUS)).toMatchObject({ source: 'guest', hasPhoto: false, initials: expect.any(String) });
    await expectNotFound(await request(5001, GUS));
    // Nothing the picker answers with carries a photo id or a Rock address.
    expect(JSON.stringify(result)).not.toMatch(/PhotoId|rock\.test|GetImage|420[0-9]|410[0-9]/);
  });

  it('marks team members with and without a photo', async () => {
    const result = await searchLeaderPicker({ groupId: 5001, locationId: 1001, scheduleId: 557, date: '2026-12-06', query: '' });
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result.data.candidates.find((c) => c.personId === ANA)).toMatchObject({ hasPhoto: true, initials: 'AR' });
    expect(result.data.candidates.find((c) => c.personId === VERA)).toMatchObject({ hasPhoto: false });
    expect(JSON.stringify(result)).not.toMatch(/PhotoId|rock\.test|GetImage|410[0-9]/);
  });
});

describe('the shared place check', () => {
  const twenty = () => Array.from({ length: 20 }, () => request(5001, ANA));

  it('checks the picker once for a screen of pictures', async () => {
    const all = await Promise.all(twenty());
    expect(all.every((r) => r.status === 200)).toBe(true);
    expect(reads('/GroupMembers')).toBeLessThanOrEqual(2);
    const before = mockGet.mock.calls.length;
    await Promise.all(twenty());
    // Only the session's own reads, if any: the place itself is not read again.
    expect(mockGet.mock.calls.length).toBe(before);
  });

  it('checks the team grid once for a screen of pictures', async () => {
    const all = await Promise.all(Array.from({ length: 20 }, (_, i) => gridPhoto(url(5001, i % 2 ? ANA : BEN))));
    expect(all.every((r) => r.status === 200)).toBe(true);
    expect(reads('/AttendanceOccurrences')).toBe(1);
  });

  it('checks an older page of the read-only grid once too, not once per picture', async () => {
    jest.setSystemTime(new Date('2027-06-14T00:00:00Z'));
    const older = () => gridPhoto(new Request(`${url(5001, ANA).url}&from=2026-12-06`));
    const all = await Promise.all(Array.from({ length: 20 }, older));
    expect(all.every((r) => r.status === 200)).toBe(true);
    expect(reads('/AttendanceOccurrences')).toBe(1);
  });

  it('is never shared across signed-in people', async () => {
    expect((await request(5001, ANA)).status).toBe(200);
    as(VERA);
    mockFetch.mockClear();
    await expectNotFound(await request(5001, ANA));
  });

  it('keeps no refusal: access given a moment later answers at once', async () => {
    const leading = db.GroupMembers.filter((m) => m.GroupId === 5001 && m.PersonId === ME);
    db.GroupMembers = db.GroupMembers.filter((m) => !leading.includes(m));
    mockGet.mockImplementation(fakeRock(db).get as any);
    await expectNotFound(await request(5001, ANA));
    db.GroupMembers.push(...leading);
    expect((await request(5001, ANA)).status).toBe(200);
  });

  it('sees a member who joined since the check, and forgets the check after a minute', async () => {
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    expect((await request(5001, ANA)).status).toBe(200);
    db.People.find((p) => p.Id === NORA)!.PhotoId = 4500;
    db.GroupMembers.push({ Id: 9601, GroupId: 5001, PersonId: NORA, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
    expect((await request(5001, NORA)).status).toBe(200);

    // Removed from the team: the kept check answers for at most a minute.
    db.GroupMembers = db.GroupMembers.filter((m) => m.PersonId !== ANA || m.GroupId !== 5001);
    mockGet.mockImplementation(fakeRock(db).get as any);
    now.mockReturnValue(1_000_000 + 59_000);
    expect((await request(5001, ANA)).status).toBe(200);
    now.mockReturnValue(1_000_000 + 60_001);
    expect((await request(5001, ANA)).status).toBe(404);
  });
});
