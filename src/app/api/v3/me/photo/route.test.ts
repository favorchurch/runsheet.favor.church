import { afterAll, beforeEach, afterEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fakeRock, type FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { ANA, BEN, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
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
const realFetch = globalThis.fetch;

let db: FakeDb;

const as = (personId: number) => mockSession.mockResolvedValue(leaderSession(personId));
const request = (query = '') => GET(new Request(`https://runsheet.test/api/v3/me/photo${query}`));
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const jpeg = (init: ResponseInit = {}) => new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' }, ...init });

beforeEach(() => {
  clearLeaderRefusedLookupsForTests();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = leaderWorld();
  db.People.find((p) => p.Id === ANA)!.PhotoId = 4101;
  db.People.find((p) => p.Id === BEN)!.PhotoId = 4102;
  mockGet.mockImplementation(fakeRock(db).get as any);
  mockFetch.mockImplementation(async () => jpeg());
  globalThis.fetch = mockFetch as any;
  as(ANA);
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  globalThis.fetch = realFetch;
});

async function expectEmpty(res: Response, status: number) {
  expect(res.status).toBe(status);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(await res.text()).toBe('');
}

describe('own photo route: allowed', () => {
  it('relays the signed-in person photo, private for 15 minutes and image only', async () => {
    const res = await request();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect(res.headers.get('cache-control')).toBe('private, max-age=900');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
  });

  it('asks Rock for exactly the session person photo, server side, with no key and no redirect following', async () => {
    await request();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://rock.test.invalid/GetImage.ashx?id=4101&width=96&height=96&mode=crop');
    expect(init.redirect).toBe('manual');
    expect(JSON.stringify(init.headers ?? {})).not.toMatch(/test-rock-api-key|Authorization/i);
  });

  it('ignores a person id in the query: another person id still gets the signed-in photo', async () => {
    const res = await request(`?personId=${BEN}&groupId=5001&v=${BEN}`);
    expect(res.status).toBe(200);
    const urls = mockFetch.mock.calls.map(([url]) => String(url));
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain('id=4101');
    expect(urls.join(' ')).not.toContain('4102');
    expect(mockGet.mock.calls.map(([, params]) => JSON.stringify(params ?? {})).join(' ')).not.toContain(String(BEN));
  });

  it('never puts the Rock host, key or photo id in what the browser gets', async () => {
    const res = await request();
    const all = [...res.headers.entries()].map(([k, v]) => `${k}: ${v}`).join('\n');
    expect(all).not.toMatch(/rock\.test|test-rock-api-key|GetImage|4101/);
  });
});

describe('own photo route: refused', () => {
  it('answers the same empty 404 when Rock sends something other than a picture', async () => {
    mockFetch.mockImplementation(async () => new Response('<html>not a picture</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    await expectEmpty(await request(), 404);
  });

  it('is 401 when signed out, without reading Rock', async () => {
    mockSession.mockRejectedValue(new Error('FORBIDDEN'));
    await expectEmpty(await request(), 401);
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('is 404 when the sign-in has no Rock person', async () => {
    mockSession.mockResolvedValue({ contact: { id: 0 } } as any);
    await expectEmpty(await request(), 404);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('is 404 when the person has no photo, without asking Rock for an image', async () => {
    db.People.find((p) => p.Id === ANA)!.PhotoId = null;
    await expectEmpty(await request(), 404);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('is 404 when Rock refuses the image, sends a non-image, or cannot be reached', async () => {
    mockFetch.mockResolvedValueOnce(new Response('denied', { status: 403 }));
    await expectEmpty(await request(), 404);
    mockFetch.mockResolvedValueOnce(new Response('<html>login</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    await expectEmpty(await request(), 404);
    mockFetch.mockRejectedValueOnce(new TypeError('fetch failed at https://rock.test.invalid'));
    await expectEmpty(await request(), 404);
  });

  it('is 404 when the Rock read of the person fails, and logs only the error name', async () => {
    mockGet.mockRejectedValue(new Error('Rock said no at https://rock.test.invalid with key test-rock-api-key'));
    await expectEmpty(await request(), 404);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith('[v3-me-photo] photo failed', 'Error');
    expect(JSON.stringify((console.error as jest.Mock).mock.calls)).not.toMatch(/rock\.test|test-rock-api-key/);
  });
});
