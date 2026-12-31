import { afterAll, afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { redisSuite } from './testRedis';
import { testPerson } from './testPerson';

/** The preview-only test pass: a made-up Rock, the real route and, for the pass itself, a real redis-server. */
type Client = { destroy(): void };
const mockClients: Client[] = [];

// Each case loads the app afresh, with a client of its own, so they are kept here and closed together.
jest.mock('redis', () => {
  const redis = jest.requireActual<typeof import('redis')>('redis');
  return {
    ...redis,
    createClient: (options: Parameters<typeof redis.createClient>[0]) => {
      const client = redis.createClient(options);
      mockClients.push(client);
      return client;
    },
  };
});
jest.mock('@/constants/server', () => ({
  ...(jest.requireActual('@/constants/server') as object),
  ROCK_API_URL: 'https://rock.example.test/api',
  ROCK_API_KEY: 'app-key',
  get REDIS_URL() {
    return process.env.TEST_REDIS_URL ?? '';
  },
}));

const ORIGIN = 'https://runsheet.example.test';
const SECRET = 'made-up-server-secret';

const person = (Id: number, LastName: string, RecordStatusValueId = 3, IsDeceased = false) => ({
  Id,
  LastName,
  RecordStatusValueId,
  IsDeceased,
});
const PEOPLE = [
  person(1, 'ZZ Test Manila'),
  person(2, 'Person'),
  person(3, 'ZZ Test Inactive', 4),
  person(4, 'ZZ Test Deceased', 3, true),
  person(5, 'Not ZZ Test'),
];

const rockState = { down: false };
const rock = jest.fn(async (input: unknown): Promise<Response> => {
  if (rockState.down) return new Response('down', { status: 500 });
  const url = new URL(String(input));
  const filter = url.searchParams.get('$filter') ?? '';
  let rows: unknown[] = [];
  if (url.pathname === '/api/People') rows = PEOPLE.filter(({ Id }) => new RegExp(`^Id eq ${Id}\\b`).test(filter));
  // Person 1 is on the Manila staff, so their pass opens /mcp.
  if (url.pathname === '/api/GroupMembers') rows = [{ Id: 1, GroupId: 900, GroupRoleId: 1, GroupTypeId: 28 }];
  if (url.pathname === '/api/Groups') rows = [{ Id: 900, GroupTypeId: 28, Name: 'Team', ParentGroupId: 32893, IsActive: true }];
  return new Response(JSON.stringify(rows));
});

const PREVIEW: Record<string, string> = {
  APP_MCP: 'on',
  APP_MCP_STEPS: '1',
  AUTH0_BASE_URL: ORIGIN,
  CRON_SECRET: SECRET,
  ROCK_ENVIRONMENT: 'preview',
  VERCEL_ENV: 'preview',
};
const realFetch = globalThis.fetch;
const before = { ...process.env };

beforeEach(() => {
  rockState.down = false;
  rock.mockClear();
  globalThis.fetch = rock as unknown as typeof fetch;
  for (const method of ['log', 'info', 'warn', 'error'] as const) jest.spyOn(console, method).mockImplementation(() => undefined);
});
afterEach(() => {
  for (const name of Object.keys(PREVIEW)) {
    if (before[name] === undefined) delete process.env[name];
    else process.env[name] = before[name];
  }
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

describe('testPerson', () => {
  it('answers for an active person whose last name starts with “ZZ Test”', async () => {
    expect(await testPerson(1)).toEqual({ sub: 'role-proof|1', lastName: 'ZZ Test Manila' });
  });

  it.each([
    ['with another last name', 2],
    ['who is inactive', 3],
    ['who has died', 4],
    ['whose last name only holds “ZZ Test” further on', 5],
    ['Rock has no record of', 99],
  ])('is null for a person %s', async (_who, personId) => {
    expect(await testPerson(personId)).toBeNull();
  });

  it('is null when Rock answers with someone else', async () => {
    rock.mockResolvedValueOnce(new Response(JSON.stringify([person(2, 'ZZ Test Other')])));
    expect(await testPerson(1)).toBeNull();
  });
});

redisSuite('POST /api/mcp-auth/test-pass', () => {
  afterAll(() => {
    for (const client of mockClients.splice(0)) client.destroy();
  });

  /** The app as a deployment with these settings has it: what it is deployed as is read once, when it starts. */
  const deployed = (changes: Record<string, string | undefined> = {}) => {
    for (const [name, value] of Object.entries({ ...PREVIEW, ...changes })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    let loaded: { route: typeof import('@/app/api/mcp-auth/test-pass/route'); mcp: typeof import('@/app/mcp/route') };
    jest.isolateModules(() => {
      loaded = { route: jest.requireActual('@/app/api/mcp-auth/test-pass/route'), mcp: jest.requireActual('@/app/mcp/route') };
    });
    return loaded!;
  };

  type Method = 'DELETE' | 'GET' | 'HEAD' | 'OPTIONS' | 'PATCH' | 'POST' | 'PUT';
  const ask = (
    app: ReturnType<typeof deployed>,
    personId: unknown,
    authorization: string | null = `Bearer ${SECRET}`,
    method: Method = 'POST',
  ) =>
    app.route[method](
      new Request(`${ORIGIN}/api/mcp-auth/test-pass`, {
        method,
        headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) },
        ...(method === 'POST' ? { body: JSON.stringify({ personId }) } : {}),
      }),
    );

  it('gives a test person a pass that /mcp takes, on a preview with the secret', async () => {
    const app = deployed();
    const answer = await ask(app, 1);
    expect(answer.status).toBe(200);
    const { access_token: pass } = (await answer.json()) as { access_token: string };

    const listed = await app.mcp.POST(
      new Request(`${ORIGIN}/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${pass}` },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
    );
    expect(listed.status).toBe(200);
  });

  it.each([
    ['in production', { VERCEL_ENV: 'production' }],
    ['in development', { VERCEL_ENV: undefined }],
    ['with Rock not set at all', { ROCK_ENVIRONMENT: undefined }],
    ['with Rock set to production', { ROCK_ENVIRONMENT: 'production' }],
    ['with no secret set', { CRON_SECRET: undefined }],
    ['while assistant sign-in is shut', { APP_MCP: undefined }],
  ])('is not there %s', async (_where, changes) => {
    expect((await ask(deployed(), 1)).status).toBe(200);
    expect((await ask(deployed(changes), 1)).status).toBe(404);
  });

  it.each([
    ['no secret', null],
    ['a wrong secret', 'Bearer not-the-secret'],
    ['the secret without “Bearer”', SECRET],
  ])('is not there for %s', async (_what, authorization) => {
    const app = deployed();
    expect((await ask(app, 1)).status).toBe(200);
    expect((await ask(app, 1, authorization)).status).toBe(404);
  });

  it.each([
    ['a person with another last name', 2],
    ['an inactive test person', 3],
    ['a test person who has died', 4],
    ['a person Rock has no record of', 99],
    ['an id that is no number', '1'],
  ])('is not there for %s', async (_who, personId) => {
    const app = deployed();
    expect((await ask(app, 1)).status).toBe(200);
    expect((await ask(app, personId)).status).toBe(404);
  });

  it.each(['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'PUT'] as const)('is not there for %s', async (method) => {
    const app = deployed();
    expect((await ask(app, 1)).status).toBe(200);
    expect((await ask(app, 1, `Bearer ${SECRET}`, method)).status).toBe(404);
    expect((await ask(deployed({ VERCEL_ENV: 'production' }), 1, `Bearer ${SECRET}`, method)).status).toBe(404);
  });

  it('is not there while Rock is down', async () => {
    const app = deployed();
    expect((await ask(app, 1)).status).toBe(200);
    rockState.down = true;
    expect((await ask(app, 1)).status).toBe(404);
  });
});
