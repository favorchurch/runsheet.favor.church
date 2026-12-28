import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { MAX_PAGES, PAGE_SIZE, RockPagingLimitError } from '@/server-actions/v3/roster/rockMyRoster';
import { fakeRock, type FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { clearLeaderRefusedLookupsForTests, readSoft, LeaderRockRefused, readAll, readByIds, refusalStatus, rockRead } from '@/server-actions/v3/roster/leader/read/leaderRockReads';

jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  RockHttpError: class RockHttpError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  },
}));

const mockGet = jest.mocked(rockGet);
let db: FakeDb;
let rock: ReturnType<typeof fakeRock>;

const things = (n: number) => Array.from({ length: n }, (_, i) => ({ Id: i + 1, Group: 7 }));

function installRock(faults: Record<string, number> = {}) {
  rock = fakeRock(db, { faults });
  mockGet.mockImplementation(rock.get as any);
}

beforeEach(() => {
  jest.clearAllMocks();
  db = { Things: things(PAGE_SIZE + 120) };
  installRock();
});

describe('refusalStatus', () => {
  it('reads 401 and 403 from a RockHttpError and from the access resolver\'s plain message', () => {
    expect(refusalStatus(Object.assign(new Error('x'), { status: 401 }))).toBe(401);
    expect(refusalStatus(Object.assign(new Error('x'), { status: 403 }))).toBe(403);
    expect(refusalStatus(new Error('Rock API error 403: nope'))).toBe(403);
    expect(refusalStatus(new Error('Rock API error: 401 nope'))).toBe(401);
  });

  it('is null for any other failure', () => {
    expect(refusalStatus(Object.assign(new Error('x'), { status: 500 }))).toBeNull();
    expect(refusalStatus(new Error('Rock API error: 404 x'))).toBeNull();
    expect(refusalStatus('Rock API error: 401')).toBeNull();
  });
});

describe('rockRead', () => {
  it('turns a refusal into LeaderRockRefused naming the call and leaves other errors alone', async () => {
    installRock({ '/Things': 401 });
    await expect(rockRead('/Things', {})).rejects.toMatchObject({ name: 'LeaderRockRefused', call: 'GET /Things', status: 401 });
    installRock({ '/Things': 500 });
    await expect(rockRead('/Things', {})).rejects.not.toBeInstanceOf(LeaderRockRefused);
  });
});

describe('readAll', () => {
  it('pages by key past one full page and returns every row once', async () => {
    const rows = await readAll('/Things', { filter: 'Group eq 7', select: 'Id,Group' });
    expect(rows).toHaveLength(PAGE_SIZE + 120);
    expect(new Set(rows.map((r) => r.Id)).size).toBe(PAGE_SIZE + 120);
    expect(rock.callsTo('/Things')).toHaveLength(2);
    expect(String(rock.callsTo('/Things')[1].params.$filter)).toContain(`Id gt ${PAGE_SIZE}`);
  });

  it('always selects Id, which the key paging needs', async () => {
    await readAll('/Things', { filter: 'Group eq 7', select: 'Group' });
    expect(rock.callsTo('/Things')[0].params.$select).toBe('Id,Group');
  });

  it('throws instead of returning a partial list past the page limit', async () => {
    db.Things = things(PAGE_SIZE * MAX_PAGES + 1);
    await expect(readAll('/Things', { filter: 'Group eq 7', select: 'Id' })).rejects.toBeInstanceOf(RockPagingLimitError);
  });

  it('throws when a page does not advance the key', async () => {
    mockGet.mockResolvedValue(Array.from({ length: PAGE_SIZE }, () => ({ Id: 5 })));
    await expect(readAll('/Things', { filter: 'Group eq 7', select: 'Id' })).rejects.toBeInstanceOf(RockPagingLimitError);
  });
});

describe('readByIds', () => {
  it('reads ids ten at a time, skips bad and repeated ids, and reads nothing for none', async () => {
    const rows = await readByIds('/Things', [1, 2, 2, 3, 0, -4, 5.5, ...Array.from({ length: 20 }, (_, i) => 100 + i)], 'Id');
    expect(rows.map((r) => r.Id).sort((a, b) => a - b)).toEqual([1, 2, 3, ...Array.from({ length: 20 }, (_, i) => 100 + i)]);
    expect(rock.callsTo('/Things')).toHaveLength(3);
    rock.calls.length = 0;
    expect(await readByIds('/Things', [], 'Id')).toEqual([]);
    expect(rock.calls).toHaveLength(0);
  });

  it('applies the extra filter to every chunk and reads another property when asked', async () => {
    const rows = await readByIds('/Things', [1, 2, 3], 'Id,Group', { property: 'Id', extraFilter: 'Group eq 9' });
    expect(rows).toEqual([]);
    expect(String(rock.callsTo('/Things')[0].params.$filter)).toBe('(Id eq 1 or Id eq 2 or Id eq 3) and Group eq 9');
  });
});

it('fresh calls bypass and do not fill leader lookup memory', async () => {
  clearLeaderRefusedLookupsForTests();
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const read = jest.fn<() => Promise<string>>().mockRejectedValue(new Error('Rock API error: 401 refused'));
  const lookup = () => readSoft('/Things', [], read, 'fallback');
  await lookup();
  await runAsCaller(({ personId: 1, personIds: [1] } as CallerSession), lookup, { fresh: true });
  expect(read).toHaveBeenCalledTimes(2);
  clearLeaderRefusedLookupsForTests();
  read.mockClear();
  await runAsCaller(({ personId: 1, personIds: [1] } as CallerSession), lookup, { fresh: true });
  await lookup();
  expect(read).toHaveBeenCalledTimes(2);
  warn.mockRestore();
});
