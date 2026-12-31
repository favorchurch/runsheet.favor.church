import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { assertCallerMayWrite, callerSession, callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';
import { ROCK_PERSON_FOUND_CLAIM, ROCK_PERSON_ID_CLAIM, ROCK_PERSON_IDS_CLAIM } from '@/auth0-hooks/server/claims';
import * as kernel from './kernel/app-mcp';
import { proveExample } from './kernel/app-mcp-proof';
import { runsheetPorts } from './ports';
import { freePort, redisSuite } from './testRedis';
import { groupsAsked } from './testRock';

type User = Record<string, unknown> | null;
const signedIn: { user: User; fails?: Error } = { user: null };

jest.mock('redis', () => jest.requireActual<typeof import('./testRedis')>('./testRedis').keepingClients(jest.requireActual<typeof import('redis')>('redis')));
jest.mock('next/headers', () => ({ headers: async () => new Headers() }));
jest.mock('@auth0/nextjs-auth0', () => ({
  getSession: async () => {
    if (signedIn.fails) throw signedIn.fails;
    return signedIn.user ? { user: signedIn.user } : null;
  },
}));
jest.mock('@/constants/server', () => ({
  ...(jest.requireActual('@/constants/server') as object),
  ROCK_API_URL: 'https://rock.example.test/api',
  ROCK_API_KEY: 'app-key',
  get REDIS_URL() {
    return process.env.TEST_REDIS_URL ?? '';
  },
}));

/** A made-up Rock: the ids in `people` exist, those in `staff` are on the Manila staff. */
const rock = {
  people: new Set<number>(),
  staff: new Set<number>(),
  broken: (_path: string, _filter: string): boolean => false,
  reads: [] as { path: string; cache?: string }[],
  invalid: '',
  rostered: false,
};

const realFetch = globalThis.fetch;
const rockFetch = async (input: unknown, init: RequestInit = {}): Promise<Response> => {
  const url = new URL(String(input));
  const at = url.pathname.replace(/^\/api/, '');
  const filter = url.searchParams.get('$filter') ?? '';
  rock.reads.push({ path: at, cache: init.cache });
  if (rock.invalid === at) return new Response('null');
  if (rock.broken(at, filter)) return new Response('broken', { status: 500 });
  const id = Number(/^(?:Id|PersonId) eq (\d+)/.exec(filter)?.[1]);
  let rows: unknown[] = [];
  if (at === '/People' && rock.people.has(id)) {
    rows = [{ Id: id, FirstName: 'Test', FullName: 'Test Person', Email: 'test.person@example.test', PrimaryCampusId: 1 }];
  }
  if (at === '/People' && filter.startsWith('Email eq')) rows = [{ Id: 9, FirstName: 'Test', PrimaryCampusId: 1 }];
  if (at === '/GroupMembers' && rock.staff.has(id)) rows = [{ Id: 1, GroupId: 900, GroupRoleId: 1, GroupTypeId: 28 }];
  if (at === '/Groups' && filter.startsWith('Id eq ')) rows = groupsAsked(filter);
  if (at === '/Groups' && filter.startsWith('GroupTypeId eq 28')) rows = [{ Id: 900, GroupTypeId: 28, Name: 'Team', ParentGroupId: 32893 }];
  if (rock.rostered && at === '/PersonAlias') rows = [{ Id: 10 }];
  if (rock.rostered && at === '/Attendances') rows = [{ OccurrenceId: 20, CampusId: 1, StartDateTime: '2099-09-27T15:00:00' }];
  if (rock.rostered && at === '/AttendanceOccurrences') rows = [{ Id: 20, ScheduleId: 30, OccurrenceDate: '2099-09-27T00:00:00' }];
  return new Response(JSON.stringify(rows));
};

const person = (id: number, extra: Record<string, unknown> = {}): User => ({
  sub: 'auth0|made-up',
  email: 'test.person@example.test',
  email_verified: true,
  [ROCK_PERSON_ID_CLAIM]: id,
  [ROCK_PERSON_FOUND_CLAIM]: true,
  [ROCK_PERSON_IDS_CLAIM]: [id],
  ...extra,
});

const grant = (personId: number, extra: Partial<kernel.Grant> = {}): kernel.Grant => ({
  id: 'grant',
  personId,
  personIds: [personId],
  sub: 'auth0|made-up',
  clientId: 'dcr_made_up',
  clientName: 'Made-up assistant',
  scopes: ['read'],
  createdAt: 0,
  lastUsedAt: 0,
  ...extra,
});

const env = { ...process.env };
beforeEach(() => {
  process.env.AUTH0_BASE_URL = 'https://runsheet.example.test/somewhere';
  delete process.env.VERCEL_ENV;
  signedIn.user = null;
  delete signedIn.fails;
  rock.people = new Set();
  rock.staff = new Set();
  rock.broken = () => false;
  rock.reads = [];
  rock.invalid = '';
  rock.rostered = false;
  globalThis.fetch = rockFetch as typeof fetch;
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  process.env = { ...env, TEST_REDIS_URL: process.env.TEST_REDIS_URL };
  if (!process.env.TEST_REDIS_URL) delete process.env.TEST_REDIS_URL;
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

describe('settings', () => {
  it('takes the origin from AUTH0_BASE_URL and keys under the app prefix', () => {
    const ports = runsheetPorts();
    expect(ports.app).toBe('runsheet');
    expect(ports.origin).toBe('https://runsheet.example.test');
    expect(ports.redisPrefix).toBe('runsheet:test:mcp:');
  });

  it.each([
    ['production', 'production'],
    ['preview', 'preview'],
    ['development', 'development'],
    [undefined, 'development'],
    ['', 'development'],
  ])('reads VERCEL_ENV %j as %s', (deployed, expected) => {
    if (deployed !== undefined) process.env.VERCEL_ENV = deployed;
    expect(runsheetPorts().environment).toBe(expected);
  });
});

describe('browserPerson', () => {
  const ask = () => runsheetPorts().browserPerson();

  it('is null when signed out', async () => {
    await expect(ask()).resolves.toBeNull();
  });

  it('is null for a signed-in account with no Rock person', async () => {
    signedIn.user = person(0, { [ROCK_PERSON_FOUND_CLAIM]: false, email_verified: false, [ROCK_PERSON_IDS_CLAIM]: [] });
    await expect(ask()).resolves.toBeNull();
  });

  it('is the person the website sees, with the ids it works access out with', async () => {
    rock.people = new Set([11, 12]);
    signedIn.user = person(11, { [ROCK_PERSON_IDS_CLAIM]: [12, 11] });
    await expect(ask()).resolves.toEqual({
      personId: 11,
      personIds: [11, 12],
      sub: 'auth0|made-up',
      name: 'Test Person',
      email: 'test.person@example.test',
      campus: 'MNL',
    });
  });

  it('leaves out the other ids when the person was found by email and not by the sign-in', async () => {
    signedIn.user = person(21, { [ROCK_PERSON_FOUND_CLAIM]: false, [ROCK_PERSON_IDS_CLAIM]: [21, 22] });
    await expect(ask()).resolves.toMatchObject({ personId: 9, personIds: [9] });
  });

  it('leaves out the other ids when the sign-in says its own person was not found, even if the ids agree', async () => {
    signedIn.user = person(9, { [ROCK_PERSON_FOUND_CLAIM]: false, [ROCK_PERSON_IDS_CLAIM]: [9, 22] });
    await expect(ask()).resolves.toMatchObject({ personId: 9, personIds: [9] });
  });

  it('leaves out the other ids when the named person is not the one found', async () => {
    signedIn.user = person(31, { [ROCK_PERSON_IDS_CLAIM]: [31, 32] });
    await expect(ask()).resolves.toMatchObject({ personId: 9, personIds: [9] });
  });

  it('throws when Rock cannot be read', async () => {
    rock.broken = () => true;
    signedIn.user = person(41);
    await expect(ask()).rejects.toThrow('Rock API error 500');
  });

  it('throws when the session cannot be read', async () => {
    signedIn.fails = new Error('session store down');
    await expect(ask()).rejects.toThrow('session store down');
  });
});

describe('resolve', () => {
  const resolve = (personGrant: kernel.Grant, fresh = true) => runsheetPorts().resolve(personGrant, fresh);

  it('lets in a person the website lets in, with every id of the pass', async () => {
    rock.people = new Set([1, 2]);
    rock.staff = new Set([2]);
    const answer = await resolve(grant(1, { personIds: [2, 1], checked: true }));
    expect(answer).toMatchObject({
      ok: true,
      session: { personId: 1, personIds: [1, 2], sub: 'auth0|made-up', assistant: 'Made-up assistant' },
    });
  });

  it('does not name an assistant Favor has not checked', async () => {
    rock.people = new Set([1]);
    rock.staff = new Set([1]);
    const answer = await resolve(grant(1));
    expect(answer.ok && answer.session).not.toHaveProperty('assistant');
    expect(answer.ok).toBe(true);
  });

  it.each([
    ['an inactive or unknown person', [] as number[]],
    ['a person with no access', [1]],
  ])('answers no-access for %s', async (_who, people) => {
    rock.people = new Set(people);
    await expect(resolve(grant(1))).resolves.toEqual({ ok: false, why: 'no-access' });
  });

  it.each([
    ['the person', '/People'],
    ['their teams', '/GroupMembers'],
  ])('answers outage when Rock cannot read %s', async (_what, broken) => {
    rock.people = new Set([1]);
    rock.broken = (at) => at === broken;
    await expect(resolve(grant(1))).resolves.toEqual({ ok: false, why: 'outage' });
  });

  it.each(['/People', '/GroupMembers'])('answers outage for an invalid list from %s', async (path) => {
    rock.people = new Set([1]);
    rock.invalid = path;
    await expect(resolve(grant(1))).resolves.toEqual({ ok: false, why: 'outage' });
  });

  it.each(['/Schedules', '/Categories'])('answers outage for a rostered person when %s is null', async (path) => {
    rock.people = new Set([1]);
    rock.rostered = true;
    rock.invalid = path;
    await expect(resolve(grant(1))).resolves.toEqual({ ok: false, why: 'outage' });
  });

  it('answers outage when the roster could not be read and nothing else lets them in', async () => {
    rock.people = new Set([1]);
    rock.broken = (at) => at === '/Categories';
    await expect(resolve(grant(1))).resolves.toEqual({ ok: false, why: 'outage' });
  });

  it('answers outage when another of their ids could not be read and nothing else lets them in', async () => {
    rock.people = new Set([1, 2]);
    rock.broken = (at, filter) => at === '/People' && filter.startsWith('Id eq 2');
    await expect(resolve(grant(1, { personIds: [1, 2] }))).resolves.toEqual({ ok: false, why: 'outage' });
  });

  it('lets in a partial answer that is enough on its own', async () => {
    rock.people = new Set([1]);
    rock.staff = new Set([1]);
    rock.broken = (at) => at === '/Categories';
    await expect(resolve(grant(1))).resolves.toMatchObject({ ok: true });
  });

  it('skips every cache when asked for a fresh answer', async () => {
    rock.people = new Set([1]);
    rock.staff = new Set([1]);
    rock.rostered = true;
    await resolve(grant(1), true);
    expect(rock.reads.length).toBeGreaterThan(5);
    expect(rock.reads.filter(({ cache }) => cache !== 'no-store')).toEqual([]);

    rock.reads = [];
    await resolve(grant(1), false);
    // What is about the person never comes from a cache. Only the shared lists may.
    for (const path of ['/PersonAlias', '/Attendances', '/AttendanceOccurrences']) {
      expect(rock.reads.some((read) => read.path === path)).toBe(true);
      expect(rock.reads.filter((read) => read.path === path).every((read) => read.cache === 'no-store')).toBe(true);
    }
    const cached = new Set(rock.reads.filter(({ cache }) => cache !== 'no-store').map(({ path }) => path));
    expect([...cached].sort()).toEqual(['/Categories', '/Groups', '/Schedules']);
  });
});

describe('run, lock and reread', () => {
  const session = { personId: 1, personIds: [1] } as never;

  // Writes, a change, `lock` and `reread` open together with the first tool that changes something.
  it('runs a read as the person, and passes fresh on', async () => {
    const seen = () => Promise.resolve({ who: callerSession(), fresh: callerWantsFreshReads() });
    await expect(runsheetPorts().run(session, seen)).resolves.toEqual({ who: session, fresh: false });
    await expect(runsheetPorts().run(session, seen, { fresh: true })).resolves.toEqual({ who: session, fresh: true });
    await expect(runsheetPorts().run(session, async () => assertCallerMayWrite({ method: 'POST', path: '/x' }))).rejects.toThrow(
      'not available',
    );
  });

  // Opens together with the first tool that changes something.
  it.each([{ writes: true }, { change: { id: 'c', seen: [], creates: [], recipients: [], heldLocks: [] } }])(
    'refuses %j before the work is called',
    async (opts) => {
      const work = jest.fn(async () => 'done');
      await expect(runsheetPorts().run(session, work, opts)).rejects.toThrow('not available');
      expect(work).not.toHaveBeenCalled();
    },
  );

  // Opens together with the first tool that changes something.
  it('has no lock', async () => {
    const work = jest.fn(async () => 'done');
    await expect(runsheetPorts().lock(['a'], work)).rejects.toThrow('not available');
    expect(work).not.toHaveBeenCalled();
  });

  // Opens together with the first tool that changes something.
  it('has no re-read', async () => {
    await expect(runsheetPorts().reread('GroupMembers/1', [])).rejects.toThrow('not available');
  });
});

describe('Redis with no REDIS_URL', () => {
  it('throws from every command, with nothing kept in memory instead', async () => {
    const { redis } = runsheetPorts();
    await expect(redis.set('k', 'v', { ttlSeconds: 5 })).rejects.toThrow('Redis is not available');
    await expect(redis.get('k')).rejects.toThrow('Redis is not available');
    await expect(redis.del('k')).rejects.toThrow('Redis is not available');
    await expect(redis.eval('return 1', [], [])).rejects.toThrow('Redis is not available');
  });
});

redisSuite('Redis port', (stop) => {
  const redis = () => runsheetPorts().redis;

  it('stores, reads and removes strings, from the first command on', async () => {
    await expect(redis().get('absent')).resolves.toBeNull();
    await expect(redis().set('k', 'v', { ttlSeconds: 30 })).resolves.toBe(true);
    await expect(redis().get('k')).resolves.toBe('v');
    await expect(redis().set('k', 'w', { ttlSeconds: 30, onlyIfAbsent: true })).resolves.toBe(false);
    await expect(redis().get('k')).resolves.toBe('v');
    await expect(redis().set('new', 'w', { ttlSeconds: 30, onlyIfAbsent: true })).resolves.toBe(true);
    await expect(redis().del('k')).resolves.toBe(1);
    await expect(redis().del('k')).resolves.toBe(0);
  });

  it('rounds a part of a second up to a whole time to live', async () => {
    await expect(redis().set('soon', 'v', { ttlSeconds: 599.4 })).resolves.toBe(true);
    await expect(redis().eval("return redis.call('TTL', KEYS[1])", ['soon'], [])).resolves.toBe(600);
  });

  it('gives back what a script returns', async () => {
    await expect(redis().eval('return ARGV[1]', [], ['a'])).resolves.toBe('a');
    await expect(redis().eval('return 7', [], [])).resolves.toBe(7);
    await expect(redis().eval('return {1, ARGV[1], {2}}', [], ['a'])).resolves.toEqual([1, 'a', [2]]);
    await expect(redis().eval('local nothing = nil\nreturn nothing', [], [])).resolves.toBeNull();
  });

  it('throws when a command fails, and works again after', async () => {
    await expect(redis().eval("return redis.call('NOSUCHCOMMAND')", [], [])).rejects.toThrow('Redis is not available');
    await expect(redis().eval('return 1', [], [])).resolves.toBe(1);
  });

  it('holds the checks of the committed copy of the shared code', async () => {
    const port = redis();
    await port.eval("return redis.call('FLUSHALL')", [], []);
    globalThis.fetch = realFetch;
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    await proveExample(kernel, port, { stopEarly: true });
  }, 120_000);

  it('throws once Redis is gone', async () => {
    await expect(redis().set('k', 'v', { ttlSeconds: 30 })).resolves.toBe(true);
    await stop();
    await expect(redis().get('k')).rejects.toThrow('Redis is not available');
    process.env.TEST_REDIS_URL = `redis://127.0.0.1:${await freePort()}`;
    await expect(redis().set('k', 'v', { ttlSeconds: 30 })).rejects.toThrow('Redis is not available');
  });
});

describe('the proof files', () => {
  it('are imported by no app code', () => {
    const src = path.join(process.cwd(), 'src');
    const importing = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.[jt]sx?$/.test(file) && !/\.test\.[jt]sx?$|__tests__|^mcp\/kernel\//.test(file))
      .filter((file) => statSync(path.join(src, file)).isFile())
      .filter((file) => /['"][^'"]*app-mcp-proof['"]/.test(readFileSync(path.join(src, file), 'utf8')));
    expect(importing).toEqual([]);
  });
});
