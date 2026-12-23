import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { RockHttpError, rockGet } from '@/server-actions/internal/rockFetch';
import { fakeRock, type FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { ANA, ME, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { VERA, withViewers } from '@/server-actions/v3/roster/viewer/viewerWorld.testkit';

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

// Loaded inside each test, so a missing route fails that test and not the whole file.
/* eslint-disable @typescript-eslint/no-var-requires */
function routes() {
  const { clearPhotoPlaces } = require('@/server-actions/v3/roster/photo/placeCache') as typeof import('@/server-actions/v3/roster/photo/placeCache');
  clearPhotoPlaces();
  const grid = (require('./route') as typeof import('./route')).GET;
  const picker = (require('./picker/route') as typeof import('./picker/route')).GET;
  const ask = (route: typeof grid, path: string) => (groupId: number, personId: number) =>
    route(new Request(`https://runsheet.test/api/v3/roster/${path}?groupId=${groupId}&personId=${personId}`));
  return { grid: ask(grid, 'photo'), picker: ask(picker, 'photo/picker') };
}
/* eslint-enable @typescript-eslint/no-var-requires */

beforeEach(() => {
  clearLeaderRefusedLookupsForTests();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = withViewers(leaderWorld());
  db.People.find((p) => p.Id === ANA)!.PhotoId = 4101;
  db.GroupMembers.push({ Id: 9600, GroupId: 5001, PersonId: VERA, GroupRoleId: 30, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
  mockGet.mockImplementation(fakeRock(db).get as any);
  globalThis.fetch = jest.fn(async () => new Response(new Uint8Array([0xff, 0xd8]), { status: 200, headers: { 'content-type': 'image/jpeg' } })) as any;
  mockSession.mockResolvedValue(leaderSession(ME));
  // The team grid's window is read from today, so today is fixed to the month of the sample world.
  jest.useFakeTimers({ now: new Date('2026-12-14T00:00:00Z'), advanceTimers: true });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the shared place check', () => {
  it('answers only for the place it checked: a warm team says nothing about another team', async () => {
    const { grid, picker } = routes();
    expect((await picker(5001, ANA)).status).toBe(200);
    expect((await picker(5003, ANA)).status).toBe(404);
    expect((await grid(5001, ANA)).status).toBe(200);
    expect((await grid(99999, ANA)).status).toBe(404);
  });

  it.each(['grid', 'picker'] as const)('does not keep a failed check: the %s answers once Rock recovers', async (place) => {
    const route = routes()[place];
    const rock = fakeRock(db).get as any;
    mockGet.mockImplementation((async (path: string, params?: Record<string, string>) => {
      if (path === '/People' && params?.$select?.includes('PhotoId')) throw new RockHttpError(500, 'down');
      return rock(path, params);
    }) as any);
    expect((await route(5001, ANA)).status).toBe(404);
    mockGet.mockImplementation(rock);
    expect((await route(5001, ANA)).status).toBe(200);
  });
});
