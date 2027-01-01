import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createHash, randomBytes } from 'node:crypto';
import * as authorize from '@/app/api/mcp-auth/authorize/route';
import * as register from '@/app/api/mcp-auth/register/route';
import * as token from '@/app/api/mcp-auth/token/route';
import * as consent from '@/app/connect-ai/allow/route';
import * as mcp from '@/app/mcp/route';
import { ROCK_PERSON_FOUND_CLAIM, ROCK_PERSON_ID_CLAIM, ROCK_PERSON_IDS_CLAIM } from '@/auth0-hooks/server/claims';
import * as appMcpModule from '@/mcp/appMcp';
import { formOf } from '@/mcp/kernel/app-mcp-proof';
import { PEOPLE, emailOf, type Role } from '@/mcp/testPeople';
import { redisSuite } from '@/mcp/testRedis';
import { groupsAsked } from '@/mcp/testRock';
import * as redisClient from '@/server-actions/internal/redisClient';
import { tellAssistantsOfSignIn } from '@/mcp/signedIn';
import { endConnectedAssistant, readConnectedAssistants } from './connectedAssistants';

const ORIGIN = 'https://runsheet.example.test';
const RETURN_ADDRESS = 'http://127.0.0.1:4567/callback';
const OTHER_ORIGIN = 'https://other.example.test';

const signedIn: { user: Record<string, unknown> | null } = { user: null };
const requestHeaders = { value: new Headers({ origin: ORIGIN }) };
const headersMock = jest.fn(async () => requestHeaders.value);

jest.mock('redis', () => jest.requireActual<typeof import('@/mcp/testRedis')>('@/mcp/testRedis').keepingClients(jest.requireActual<typeof import('redis')>('redis')));
jest.mock('next/headers', () => ({ headers: () => headersMock() }));
jest.mock('@auth0/nextjs-auth0', () => ({ getSession: async () => (signedIn.user ? { user: signedIn.user } : null) }));
jest.mock('@/constants/server', () => ({
  ...(jest.requireActual('@/constants/server') as object),
  ROCK_API_URL: 'https://rock.example.test/api',
  ROCK_API_KEY: 'app-key',
  get REDIS_URL() {
    return process.env.TEST_REDIS_URL ?? '';
  },
}));

const FIRST_ROLE: Role = 'campus-editor';
const SECOND_ROLE: Role = 'global-editor';
const FIRST = PEOPLE[FIRST_ROLE];
const SECOND = PEOPLE[SECOND_ROLE];

const sessionFor = (role: Role): Record<string, unknown> => {
  const person = PEOPLE[role];
  return {
    sub: `auth0|made-up-${person.id}`,
    email: emailOf(role),
    email_verified: true,
    [ROCK_PERSON_ID_CLAIM]: person.id,
    [ROCK_PERSON_FOUND_CLAIM]: true,
    [ROCK_PERSON_IDS_CLAIM]: [person.id],
  };
};

const rock = jest.fn(async (input: unknown): Promise<Response> => {
  const url = new URL(String(input));
  const at = url.pathname.replace(/^\/api/, '');
  const filter = url.searchParams.get('$filter') ?? '';
  let rows: unknown[] = [];
  if (at === '/People') {
    const id = Number(/^Id eq (\d+)/.exec(filter)?.[1]);
    if (filter.includes(`Email eq '${emailOf(FIRST_ROLE)}'`)) {
      rows = [{ Id: FIRST.id, FirstName: 'Test', FullName: `Test ${FIRST.id}`, PrimaryCampusId: 1 }];
    }
    if (id === FIRST.id || id === SECOND.id) {
      rows = [{ Id: id, FirstName: 'Test', FullName: `Test ${id}`, Email: `person-${id}@example.test`, PrimaryCampusId: 1 }];
    }
  }
  if (at === '/GroupMembers') {
    rows = [{ Id: 1, GroupId: 900, GroupRoleId: 1, GroupTypeId: 28 }];
  }
  if (at === '/Groups' && filter.startsWith('Id eq ')) rows = groupsAsked(filter);
  if (at === '/Groups' && filter.startsWith('GroupTypeId eq 28')) {
    rows = [{ Id: 900, GroupTypeId: 28, Name: 'Team', ParentGroupId: 32893 }];
  }
  return new Response(JSON.stringify(rows));
});

const realFetch = globalThis.fetch;
const SETTINGS = ['APP_MCP', 'APP_MCP_STEPS', 'AUTH0_BASE_URL'] as const;

const post = (at: string, body: string, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}${at}`, { method: 'POST', headers, body });

const form = (at: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
  post(at, new URLSearchParams(fields).toString(), { 'content-type': 'application/x-www-form-urlencoded', ...headers });

let connected = 0;

async function createConnection(
  role: Role,
  name: string,
  user = sessionFor(role),
): Promise<{ accessToken: string; refreshToken: string; clientId: string }> {
  signedIn.user = user;
  const reg = await register.POST(
    post('/api/mcp-auth/register', JSON.stringify({ redirect_uris: [RETURN_ADDRESS], client_name: name }), {
      'content-type': 'application/json',
      // Each from an address of its own: one address may register ten an hour.
      'x-vercel-forwarded-for': `192.0.2.${(connected += 1)}`,
    }),
  );
  expect(reg.status).toBe(201);
  const { client_id: clientId } = (await reg.json()) as { client_id: string };
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: RETURN_ADDRESS,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  const started = await authorize.GET(new Request(`${ORIGIN}/api/mcp-auth/authorize?${query}`));
  expect(started.status).toBe(302);
  const allowUrl = started.headers.get('location')!;
  const cookie = started.headers.getSetCookie()[0].split(';')[0];
  const page = await consent.GET(new Request(allowUrl, { headers: { cookie } }));
  const { action, fields } = formOf(await page.text())!;
  const allowed = await consent.POST(form(action, { ...fields, decision: 'allow' }, { origin: ORIGIN, cookie }));
  expect(allowed.status).toBe(303);
  const code = new URL(allowed.headers.get('location')!).searchParams.get('code')!;
  const exchanged = await token.POST(
    form('/api/mcp-auth/token', {
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      redirect_uri: RETURN_ADDRESS,
      code_verifier: verifier,
    }),
  );
  expect(exchanged.status).toBe(200);
  const passes = (await exchanged.json()) as { access_token: string; refresh_token: string };
  return { accessToken: passes.access_token, refreshToken: passes.refresh_token, clientId };
}

const callListTools = (bearer: string) =>
  mcp.POST(
    post('/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${bearer}`,
    }),
  );

beforeEach(() => {
  process.env.AUTH0_BASE_URL = ORIGIN;
  requestHeaders.value = new Headers({ origin: ORIGIN });
  headersMock.mockClear();
  signedIn.user = null;
  rock.mockClear();
  globalThis.fetch = rock as unknown as typeof fetch;
});

afterEach(() => {
  for (const name of SETTINGS) delete process.env[name];
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

describe('connectedAssistants when APP_MCP is shut or id is invalid', () => {
  it('returns { ok: false } before touching Redis or headers when APP_MCP is unset', async () => {
    delete process.env.APP_MCP;
    const redisSpy = jest.spyOn(redisClient, 'redisCommand').mockRejectedValue(new Error('Redis must not be called'));

    await expect(readConnectedAssistants()).resolves.toEqual({ ok: false });
    await expect(endConnectedAssistant('any-id', FIRST.id)).resolves.toEqual({ ok: false });
    expect(redisSpy).not.toHaveBeenCalled();
    expect(headersMock).not.toHaveBeenCalled();
  });

  it.each(['', '   ', 'a'.repeat(201), null, undefined, 42])('refuses invalid id %j before touching headers or Redis', async (badId) => {
    process.env.APP_MCP = 'on';
    const redisSpy = jest.spyOn(redisClient, 'redisCommand').mockRejectedValue(new Error('Redis must not be called'));

    await expect(endConnectedAssistant(badId as string, FIRST.id)).resolves.toEqual({ ok: false });
    expect(redisSpy).not.toHaveBeenCalled();
    expect(headersMock).not.toHaveBeenCalled();
  });

  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1, '7', null, undefined])(
    'refuses person %j before touching headers or Redis',
    async (badPerson) => {
      process.env.APP_MCP = 'on';
      signedIn.user = sessionFor(FIRST_ROLE);
      const redisSpy = jest.spyOn(redisClient, 'redisCommand').mockRejectedValue(new Error('Redis must not be called'));

      await expect(endConnectedAssistant('some-id', badPerson as number)).resolves.toEqual({ ok: false });
      expect(redisSpy).not.toHaveBeenCalled();
      expect(headersMock).not.toHaveBeenCalled();
    },
  );
  it('answers { ok: false } when the list is read but nobody is signed in', async () => {
    process.env.APP_MCP = 'on';
    jest.spyOn(appMcpModule, 'appMcp').mockReturnValue({
      signIn: {
        connections: async () => ({
          ok: true,
          connections: [{ id: 'c1', clientName: 'Left Behind', checked: true, scopes: ['read'], createdAt: 100, lastUsedAt: 100 }],
        }),
      },
    } as never);
    signedIn.user = null;

    await expect(readConnectedAssistants()).resolves.toEqual({ ok: false });
  });

  it('passes checked: true and maps lastUsed relative to createdAt', async () => {
    process.env.APP_MCP = 'on';
    signedIn.user = sessionFor(FIRST_ROLE);
    jest.spyOn(appMcpModule, 'appMcp').mockReturnValue({
      signIn: {
        connections: async () => ({
          ok: true,
          connections: [
            { id: 'c1', clientName: 'Checked Assistant', checked: true, scopes: ['read'], createdAt: 100, lastUsedAt: 100 },
            { id: 'c2', clientName: 'Used Assistant', checked: false, scopes: ['read'], createdAt: 100, lastUsedAt: 500 },
          ],
        }),
      },
    } as never);

    await expect(readConnectedAssistants()).resolves.toEqual({
      ok: true,
      person: FIRST.id,
      assistants: [
        { id: 'c1', name: 'Checked Assistant', checked: true, since: 100, lastUsed: null },
        { id: 'c2', name: 'Used Assistant', checked: false, since: 100, lastUsed: 500 },
      ],
    });
  });
});

redisSuite('connectedAssistants with Redis', (stop) => {
  beforeEach(() => {
    process.env.APP_MCP = 'on';
    process.env.APP_MCP_STEPS = '1';
  });

  it('returns { ok: false } for signed-out callers while APP_MCP is open', async () => {
    signedIn.user = null;
    await expect(readConnectedAssistants()).resolves.toEqual({ ok: false });
    await expect(endConnectedAssistant('some-id', FIRST.id)).resolves.toEqual({ ok: false });
  });

  it('returns only ConnectedAssistant fields and sets lastUsed null when not used after connecting', async () => {
    const { accessToken } = await createConnection(FIRST_ROLE, 'Assistant One');
    let createdId: string | undefined;

    try {
      signedIn.user = sessionFor(FIRST_ROLE);
      const fresh = await readConnectedAssistants();
      expect(fresh.ok).toBe(true);
      if (!fresh.ok) return;
      expect(fresh.assistants).toHaveLength(1);
      expect(fresh.person).toBe(FIRST.id);
      const [first] = fresh.assistants;
      createdId = first.id;
      expect(Object.keys(first).sort()).toEqual(['checked', 'id', 'lastUsed', 'name', 'sendsTo', 'since']);
      expect(first).toMatchObject({
        name: 'Assistant One',
        checked: false,
        lastUsed: null,
        sendsTo: 'an app on this computer (127.0.0.1)',
      });
      expect(first).not.toHaveProperty('scopes');
      expect(first).not.toHaveProperty('personId');
      expect(first).not.toHaveProperty('personIds');
      expect(first).not.toHaveProperty('sub');
      expect(first).not.toHaveProperty('redirectUri');
      expect((await callListTools(accessToken)).status).toBe(200);
    } finally {
      if (createdId) {
        signedIn.user = sessionFor(FIRST_ROLE);
        await endConnectedAssistant(createdId, FIRST.id);
      }
    }
  });

  it('ends one of two connections, treats missing ids as ok, protects other people, and refuses another or missing origin', async () => {
    const firstOne = await createConnection(FIRST_ROLE, 'First One');
    const firstTwo = await createConnection(FIRST_ROLE, 'First Two');
    const secondOne = await createConnection(SECOND_ROLE, 'Second One');

    signedIn.user = sessionFor(FIRST_ROLE);
    const beforeFirst = await readConnectedAssistants();
    expect(beforeFirst.ok).toBe(true);
    if (!beforeFirst.ok) return;
    expect(beforeFirst.assistants.map((item) => item.name).sort()).toEqual(['First One', 'First Two']);

    const oneId = beforeFirst.assistants.find((item) => item.name === 'First One')!.id;

    // Another origin and a missing origin are both refused and do not end the connection.
    requestHeaders.value = new Headers({ origin: OTHER_ORIGIN });
    await expect(endConnectedAssistant(oneId, FIRST.id)).resolves.toEqual({ ok: false });
    expect((await callListTools(firstOne.accessToken)).status).toBe(200);

    requestHeaders.value = new Headers();
    await expect(endConnectedAssistant(oneId, FIRST.id)).resolves.toEqual({ ok: false });
    expect((await callListTools(firstOne.accessToken)).status).toBe(200);

    // Another person trying to end firstOne gets the same ok: true as a missing id, and firstOne is NOT ended.
    requestHeaders.value = new Headers({ origin: ORIGIN });
    signedIn.user = sessionFor(SECOND_ROLE);
    const missingAnswer = await endConnectedAssistant('a'.repeat(200), SECOND.id);
    const otherPersonAnswer = await endConnectedAssistant(oneId, SECOND.id);
    expect(missingAnswer).toEqual({ ok: true });
    expect(otherPersonAnswer).toEqual(missingAnswer);
    expect((await callListTools(firstOne.accessToken)).status).toBe(200);

    // First person ends one of their two connections; the other remains active.
    signedIn.user = sessionFor(FIRST_ROLE);
    await expect(endConnectedAssistant(oneId, FIRST.id)).resolves.toEqual({ ok: true });
    const afterFirst = await readConnectedAssistants();
    expect(afterFirst.ok).toBe(true);
    if (!afterFirst.ok) return;
    expect(afterFirst.assistants.map((item) => item.name)).toEqual(['First Two']);
    expect((await callListTools(firstOne.accessToken)).status).toBe(401);
    expect((await callListTools(firstTwo.accessToken)).status).toBe(200);

    // Second person's connection was unaffected.
    expect((await callListTools(secondOne.accessToken)).status).toBe(200);

    // Ending an already-gone id still answers ok: true.
    await expect(endConnectedAssistant(oneId, FIRST.id)).resolves.toEqual({ ok: true });
  });

  it('answers other-person and ends nothing when the browser is signed in as someone else', async () => {
    const { accessToken } = await createConnection(FIRST_ROLE, 'Read As First');
    signedIn.user = sessionFor(FIRST_ROLE);
    const listed = await readConnectedAssistants();
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    expect(listed.person).toBe(FIRST.id);
    const { id } = listed.assistants.find((item) => item.name === 'Read As First')!;

    signedIn.user = sessionFor(SECOND_ROLE);
    await expect(endConnectedAssistant(id, listed.person)).resolves.toEqual({ ok: false, why: 'other-person' });
    expect((await callListTools(accessToken)).status).toBe(200);

    signedIn.user = sessionFor(FIRST_ROLE);
    await expect(endConnectedAssistant(id, FIRST.id)).resolves.toEqual({ ok: true });
  });

  it('refuses a connection of the second person when the first person id is sent with it', async () => {
    const { accessToken } = await createConnection(SECOND_ROLE, 'Read As Second');
    signedIn.user = sessionFor(SECOND_ROLE);
    const listed = await readConnectedAssistants();
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const { id } = listed.assistants.find((item) => item.name === 'Read As Second')!;

    await expect(endConnectedAssistant(id, FIRST.id)).resolves.toEqual({ ok: false, why: 'other-person' });
    expect((await callListTools(accessToken)).status).toBe(200);

    await expect(endConnectedAssistant(id, SECOND.id)).resolves.toEqual({ ok: true });
  });

  it('refuses the refresh pass of an ended connection, which worked before the end', async () => {
    const { refreshToken, clientId } = await createConnection(FIRST_ROLE, 'Refresh Check');
    const before = await token.POST(
      form('/api/mcp-auth/token', { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId }),
    );
    expect(before.status).toBe(200);
    const { refresh_token: latest } = (await before.json()) as { refresh_token: string };

    signedIn.user = sessionFor(FIRST_ROLE);
    const listed = await readConnectedAssistants();
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const { id } = listed.assistants.find((item) => item.name === 'Refresh Check')!;
    await expect(endConnectedAssistant(id, FIRST.id)).resolves.toEqual({ ok: true });

    const after = await token.POST(
      form('/api/mcp-auth/token', { grant_type: 'refresh_token', refresh_token: latest, client_id: clientId }),
    );
    expect(after.status).toBe(400);
    expect(await after.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('still lists and ends a connection made before the main Rock record of the same sign-in changed', async () => {
    const { accessToken } = await createConnection(FIRST_ROLE, 'Before The Change');
    const names = async () => {
      const listed = await readConnectedAssistants();
      if (!listed.ok) throw new Error('not listed');
      return listed.assistants.map((item) => item.name);
    };
    // The new main record, reached through another sign-in: not theirs, also when both records are named.
    signedIn.user = { ...sessionFor(SECOND_ROLE), [ROCK_PERSON_IDS_CLAIM]: [SECOND.id, FIRST.id] };
    expect(await names()).not.toContain('Before The Change');

    signedIn.user = { ...sessionFor(SECOND_ROLE), sub: sessionFor(FIRST_ROLE).sub };
    const listed = await readConnectedAssistants();
    if (!listed.ok) throw new Error('not listed');
    expect(listed.person).toBe(SECOND.id);
    const { id } = listed.assistants.find((item) => item.name === 'Before The Change')!;
    await expect(endConnectedAssistant(id, SECOND.id)).resolves.toEqual({ ok: true });
    expect((await callListTools(accessToken)).status).toBe(401);
    expect(await names()).not.toContain('Before The Change');
  });

  // These change what is stored of a sign-in, so each has one that no other test uses.
  it('stops a connection when its sign-in is somebody else now, and leaves it when nothing changed', async () => {
    const user = { ...sessionFor(FIRST_ROLE), sub: 'auth0|made-up-corrected' };
    const { accessToken } = await createConnection(FIRST_ROLE, 'Corrected', user);
    await tellAssistantsOfSignIn(user);
    expect((await callListTools(accessToken)).status).toBe(200);

    await tellAssistantsOfSignIn({ ...sessionFor(SECOND_ROLE), sub: user.sub });
    const stopped = await callListTools(accessToken);
    expect(stopped.status).toBe(401);
    expect(await stopped.text()).toContain('Sign in to Runsheet again, then reconnect this assistant.');
  });

  it('keeps a connection of a person the website knows by verified email alone', async () => {
    const user = { sub: 'auth0|made-up-by-email', email: emailOf(FIRST_ROLE), email_verified: true };
    const { accessToken } = await createConnection(FIRST_ROLE, 'By Email', user);
    await tellAssistantsOfSignIn(user);
    expect((await callListTools(accessToken)).status).toBe(200);

    await tellAssistantsOfSignIn({ ...user, email_verified: false });
    expect((await callListTools(accessToken)).status).toBe(401);
  });

  it('keeps the connection when Rock cannot say who the sign-in is, and names nobody', async () => {
    const user = { ...sessionFor(FIRST_ROLE), sub: 'auth0|made-up-outage' };
    const { accessToken } = await createConnection(FIRST_ROLE, 'Outage', user);
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    rock.mockImplementationOnce(async () => new Response('down', { status: 500 }));
    await expect(tellAssistantsOfSignIn({ ...user, [ROCK_PERSON_ID_CLAIM]: SECOND.id })).resolves.toBeUndefined();
    const lines = JSON.stringify(errors.mock.calls);
    expect(lines).toContain('could not be passed');
    expect(lines).not.toContain(String(SECOND.id));
    expect(lines).not.toContain('made-up-outage');
    expect((await callListTools(accessToken)).status).toBe(200);
  });

  it('catches Redis outages and answers { ok: false } with no detail', async () => {
    signedIn.user = sessionFor(FIRST_ROLE);
    await stop();

    await expect(readConnectedAssistants()).resolves.toEqual({ ok: false });
    await expect(endConnectedAssistant('some-id', FIRST.id)).resolves.toEqual({ ok: false });
  });
});
