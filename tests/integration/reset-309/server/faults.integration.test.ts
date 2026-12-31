import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { fakeDataCache } from '@/server-actions/v3/plan/__fixtures__/fakeDataCache';
import { fakeRock } from '@/server-actions/v3/plan/__fixtures__/fakeRock';
import { begin, beginPutBack, configureStore, contentNow, editor, failWrite, healRock, originals, putBack, quiet, reset, run, seed, TEMPLATE_TITLES, titlesNow } from './world';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(() => false), redisCommand: jest.fn() }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('next/cache', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeDataCache').nextCacheMock);
jest.mock('@/server-actions/internal/rockFetch', () => jest.requireActual<any>('@/server-actions/v3/plan/__fixtures__/fakeRock').rockFetchMock);
jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({ fetchGrowSchedules: jest.fn(async () => []) }));

const mockSession = jest.mocked(getRockSession);
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  fakeDataCache.reset();
  seed();
  configureStore();
  mockSession.mockResolvedValue(editor() as any);
  quiet();
});

afterEach(() => {
  Object.assign(fakeRock, originals);
  process.env = { ...originalEnv };
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

const HOW = ['refused', 'silent'] as const;

/** Runs `scenario` once for every write there is, failing that one. Returns how many there were. */
async function atEveryWrite(how: (typeof HOW)[number], prepare: () => Promise<number>, scenario: (revision: number, at: number) => Promise<void>): Promise<number> {
  for (let at = 0; ; at++) {
    seed();
    configureStore();
    const revision = await prepare();
    const fault = failWrite(at, how);
    const end = await run(revision);
    healRock();
    if (!fault.hit) {
      expect(end).toEqual({ status: 'done' });
      return at;
    }
    expect(end).toMatchObject({ status: 'stopped', reason: 'rock', changed: at > 0 || how === 'silent' });
    // With nothing written the operation is given up, and trying again starts a new one.
    await scenario((end as { changed: boolean }).changed ? revision : await prepare(), at);
  }
}

describe.each(HOW)('a write that is %s', (how) => {
  it('at any point of a reset: a put back returns the saved runsheet', async () => {
    const before = contentNow();
    const writes = await atEveryWrite(how, () => begin(), async (revision, at) => {
      expect([at, await putBack(revision)]).toEqual([at, { status: 'done' }]);
      expect(contentNow()).toEqual(before);
    });
    // Four rows with their values and marks, then six deletes.
    expect(writes).toBeGreaterThan(20);
  });

  it('at any point of a reset: trying again completes it', async () => {
    await reset();
    const wanted = contentNow();
    await atEveryWrite(how, () => begin(), async (revision, at) => {
      expect([at, await run(revision)]).toEqual([at, { status: 'done' }]);
      expect(contentNow()).toEqual(wanted);
    });
    expect(titlesNow()).toEqual(TEMPLATE_TITLES);
  });

  it('at any point of a put back: trying again completes it, and so does another put back', async () => {
    const before = contentNow();
    let first = 0;
    // Prepared again only after a first write that was refused: the reset is there already then.
    const prepare = async () => beginPutBack(titlesNow()[0] === 'Welcome' ? first : (first = await reset()));
    await atEveryWrite(how, prepare, async (revision, at) => {
      expect([at, await run(revision)]).toEqual([at, { status: 'done' }]);
      expect(contentNow()).toEqual(before);
    });
    await atEveryWrite(how, prepare, async (_revision, at) => {
      expect([at, await putBack(first)]).toEqual([at, { status: 'done' }]);
      expect(contentNow()).toEqual(before);
    });
  });

  it('at any point of a put back from a reset that stopped half way', async () => {
    const before = contentNow();
    let stopped = 0;
    const prepare = async () => {
      if (titlesNow().includes('Welcome')) return beginPutBack(stopped);
      const revision = (stopped = await begin());
      // The third delete fails: some activities are the template's and some are the saved ones.
      let deletes = 0;
      fakeRock.del = async (url) => {
        if (++deletes === 3) throw new Error('Rock API error: 500');
        return originals.del(url);
      };
      expect(await run(revision)).toMatchObject({ status: 'stopped', changed: true });
      healRock();
      return beginPutBack(revision);
    };
    await atEveryWrite(how, prepare, async (revision, at) => {
      expect([at, await run(revision)]).toEqual([at, { status: 'done' }]);
      expect(contentNow()).toEqual(before);
    });
  });
});
