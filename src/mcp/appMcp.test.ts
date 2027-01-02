import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createHash, randomBytes } from 'node:crypto';
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match';
import { NextRequest } from 'next/server';
import * as resourceMetadata from '@/app/.well-known/oauth-protected-resource/route';
import * as resourceMetadataForMcp from '@/app/.well-known/oauth-protected-resource/mcp/route';
import * as serverMetadata from '@/app/.well-known/oauth-authorization-server/route';
import * as authorize from '@/app/api/mcp-auth/authorize/route';
import * as register from '@/app/api/mcp-auth/register/route';
import * as revoke from '@/app/api/mcp-auth/revoke/route';
import * as testPass from '@/app/api/mcp-auth/test-pass/route';
import * as token from '@/app/api/mcp-auth/token/route';
import * as consent from '@/app/connect-ai/allow/route';
import * as confirm from '@/app/connect-ai/confirm/[id]/route';
import * as mcp from '@/app/mcp/route';
import { ROCK_PERSON_FOUND_CLAIM, ROCK_PERSON_ID_CLAIM, ROCK_PERSON_IDS_CLAIM } from '@/auth0-hooks/server/claims';
import { formOf } from './kernel/app-mcp-proof';
import { redisSuite } from './testRedis';
import { groupsAsked } from './testRock';

const signedIn = { user: null as Record<string, unknown> | null };

jest.mock('redis', () => jest.requireActual<typeof import('./testRedis')>('./testRedis').keepingClients(jest.requireActual<typeof import('redis')>('redis')));
jest.mock('next/headers', () => ({ headers: async () => new Headers() }));
jest.mock('@auth0/nextjs-auth0', () => ({ getSession: async () => (signedIn.user ? { user: signedIn.user } : null) }));
jest.mock('@/constants/server', () => ({
  ...(jest.requireActual('@/constants/server') as object),
  ROCK_API_URL: 'https://rock.example.test/api',
  ROCK_API_KEY: 'app-key',
  get REDIS_URL() {
    return process.env.TEST_REDIS_URL ?? '';
  },
}));

const ORIGIN = 'https://runsheet.example.test';
const RETURN_ADDRESS = 'http://127.0.0.1:4567/callback';

/** The lines logged so far that hold any of these. */
const loggedWith = (words: string[]): string[] =>
  logged
    .map((line) => line.map((part) => (part instanceof Error ? part.stack : JSON.stringify(part))).join(' '))
    .filter((line) => words.some((word) => line.includes(word)));
const ABOUT_THE_PERSON = ['Test Person', 'test.person@example.test', 'auth0|made-up'];

/** A made-up member of the Manila staff, in a made-up Rock. */
const rockState = { down: false, staff: true };
const rock = jest.fn(async (input: unknown): Promise<Response> => {
  if (rockState.down) return new Response('down', { status: 500 });
  const url = new URL(String(input));
  const at = url.pathname.replace(/^\/api/, '');
  const filter = url.searchParams.get('$filter') ?? '';
  let rows: unknown[] = [];
  if (at === '/People' && filter.startsWith('Id eq 1 ')) {
    rows = [{ Id: 1, FirstName: 'Test', FullName: 'Test Person', Email: 'test.person@example.test', PrimaryCampusId: 1 }];
  }
  if (at === '/GroupMembers' && rockState.staff) rows = [{ Id: 1, GroupId: 900, GroupRoleId: 1, GroupTypeId: 28 }];
  if (at === '/Groups' && filter.startsWith('Id eq ')) rows = groupsAsked(filter);
  if (at === '/Groups' && filter.startsWith('GroupTypeId eq 28')) rows = [{ Id: 900, GroupTypeId: 28, Name: 'Team', ParentGroupId: 32893 }];
  return new Response(JSON.stringify(rows));
});

const realFetch = globalThis.fetch;
const SETTINGS = ['APP_MCP', 'APP_MCP_STEPS', 'RUNSHEET_MCP_ENABLED', 'AUTH0_BASE_URL'] as const;
const logged: unknown[][] = [];

beforeEach(() => {
  process.env.AUTH0_BASE_URL = ORIGIN;
  rockState.down = false;
  rockState.staff = true;
  signedIn.user = null;
  logged.length = 0;
  rock.mockClear();
  globalThis.fetch = rock as unknown as typeof fetch;
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    jest.spyOn(console, method).mockImplementation((...line: unknown[]) => void logged.push(line));
  }
});
afterEach(() => {
  for (const name of SETTINGS) delete process.env[name];
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

const post = (at: string, body: string, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}${at}`, { method: 'POST', headers, body });

const form = (at: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
  post(at, new URLSearchParams(fields).toString(), { 'content-type': 'application/x-www-form-urlencoded', ...headers });

const listTools = (bearer?: string) =>
  mcp.POST(
    post('/mcp', JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    }),
  );

const SIGN_IN_TOKEN = `e30.${Buffer.from(JSON.stringify({ exp: 4_000_000_000 })).toString('base64url')}.sig`;

describe('the lanes of POST /mcp', () => {
  it.each(['true', undefined])('gives a sign-in token to today’s handler while APP_MCP is on (its own switch: %j)', async (relay) => {
    process.env.APP_MCP = 'on';
    if (relay) process.env.RUNSHEET_MCP_ENABLED = relay;
    const answer = await listTools(SIGN_IN_TOKEN);
    expect(answer.status).toBe(relay ? 401 : 404);
    // Today's handler asks Rock whose token it is; the shared one never does.
    expect(rock.mock.calls.map(([url]) => String(url))).toEqual(
      relay ? [expect.stringContaining('/People/GetCurrentPerson')] : [],
    );
  });

  it.each([
    ['no bearer', undefined],
    ['an app pass', `favor_runsheet_development_at_${'a'.repeat(43)}`],
    ['another bearer', 'opaque'],
  ])('gives %s to the shared handler while APP_MCP is on, whatever the other switch says', async (_what, bearer) => {
    process.env.APP_MCP = 'testers';
    for (const relay of [undefined, 'true']) {
      if (relay) process.env.RUNSHEET_MCP_ENABLED = relay;
      const answer = await listTools(bearer);
      // A pass cannot be looked up without Redis, which is an outage. Anything else is no pass at all.
      const lookedUp = bearer?.startsWith('favor_') ?? false;
      expect(answer.status).toBe(lookedUp ? 503 : 401);
      if (!lookedUp) {
        expect(answer.headers.get('www-authenticate')).toContain(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`);
      }
    }
    expect(rock).not.toHaveBeenCalled();
  });

  it('answers 503 at a sign-in address while Redis is down', async () => {
    process.env.APP_MCP = 'on';
    process.env.APP_MCP_STEPS = '1';
    const answer = await register.POST(post('/api/mcp-auth/register', JSON.stringify({ redirect_uris: [RETURN_ADDRESS] })));
    expect(answer.status).toBe(503);
  });

  it.each([undefined, 'on'])('answers GET and HEAD with 405 and Allow: POST (APP_MCP %j)', async (setting) => {
    if (setting) process.env.APP_MCP = setting;
    for (const answer of [mcp.GET(), mcp.HEAD()]) {
      expect(answer.status).toBe(405);
      expect(answer.headers.get('allow')).toBe('POST');
    }
  });

  it('keeps each route dynamic on Node, with 60 seconds for /mcp and the confirm page', () => {
    for (const route of [mcp, resourceMetadata, resourceMetadataForMcp, serverMetadata, authorize, token, register, revoke, testPass, consent, confirm]) {
      expect([route.runtime, route.dynamic]).toEqual(['nodejs', 'force-dynamic']);
    }
    expect([mcp.maxDuration, confirm.maxDuration]).toEqual([60, 60]);
  });
});

describe('site-wide headers', () => {
  const OWN = ['Content-Security-Policy', 'Referrer-Policy', 'X-Frame-Options'];

  const keysFor = async (at: string) => {
    const config = jest.requireActual<{ headers(): Promise<{ source: string; headers: { key: string }[] }[]> }>('../../next.config.js');
    return (await config.headers())
      .filter(({ source }) => getPathMatch(source, { strict: true, removeUnnamedParams: true })(at))
      .flatMap(({ headers }) => headers.map(({ key }) => key));
  };

  it.each(['/connect-ai/allow', '/connect-ai/confirm/abc_123-X', '/api/mcp-auth/authorize'])('leave %s its own policy, framing and referrer headers', async (at) => {
    const keys = await keysFor(at);
    expect(keys.filter((key) => OWN.includes(key))).toEqual([]);
    expect(keys).toEqual(expect.arrayContaining(['Strict-Transport-Security', 'X-Content-Type-Options', 'X-Robots-Tag']));
  });

  it.each(['/', '/services/101', '/mcp', '/api/mcp-auth/token', '/connect-ai/allowed', '/connect-ai/allow/more', '/connect-ai/confirm', '/connect-ai/confirms/abc', '/connect-ai/confirm/abc/more'])(
    'are all still set on %s, once each',
    async (at) => {
      const keys = await keysFor(at);
      expect(keys.filter((key) => OWN.includes(key)).sort()).toEqual(OWN);
      expect(keys).toHaveLength(new Set(keys).size);
    },
  );
});

redisSuite('register, allow, call, revoke', () => {
  const user = {
    sub: 'auth0|made-up',
    email: 'test.person@example.test',
    email_verified: true,
    [ROCK_PERSON_ID_CLAIM]: 1,
    [ROCK_PERSON_FOUND_CLAIM]: true,
    [ROCK_PERSON_IDS_CLAIM]: [1],
  };

  beforeEach(async () => {
    process.env.APP_MCP = 'on';
    process.env.APP_MCP_STEPS = '1';
    signedIn.user = user;
  });

  const registered = async () => {
    const answer = await register.POST(
      post('/api/mcp-auth/register', JSON.stringify({ redirect_uris: [RETURN_ADDRESS], client_name: 'Made-up assistant' }), {
        'content-type': 'application/json',
      }),
    );
    expect(answer.status).toBe(201);
    return ((await answer.json()) as { client_id: string }).client_id;
  };

  const start = (clientId: string, verifier: string) => {
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: RETURN_ADDRESS,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    });
    // What Next hands a route. Its `url` says `localhost` where the browser asked for `127.0.0.1`, also in a return address.
    return authorize.GET(new NextRequest(`${ORIGIN}/api/mcp-auth/authorize?${query}`));
  };

  /** The consent page of a new request, and the cookie that ties it to this browser. */
  const consentPage = async (clientId: string, verifier: string) => {
    const started = await start(clientId, verifier);
    expect(started.status).toBe(302);
    const at = started.headers.get('location')!;
    expect(at).toMatch(`${ORIGIN}/connect-ai/allow?request=`);
    const cookie = started.headers.getSetCookie()[0].split(';')[0];
    return { at, cookie, page: await consent.GET(new Request(at, { headers: { cookie } })) };
  };

  const decide = async (cookie: string, html: string, decision: 'allow' | 'cancel') => {
    const { action, fields } = formOf(html)!;
    return consent.POST(form(action, { ...fields, decision }, { origin: ORIGIN, cookie }));
  };

  it('gives a pass that /mcp takes until it is revoked, and logs nothing about the person or the pass', async () => {
    const without = await listTools();
    expect(without.status).toBe(401);
    expect(without.headers.get('www-authenticate')).toContain('resource_metadata=');

    const clientId = await registered();
    const verifier = randomBytes(32).toString('base64url');
    const { cookie, page } = await consentPage(clientId, verifier);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
    expect(page.headers.get('cache-control')).toBe('no-store');
    expect(page.headers.get('referrer-policy')).toBe('same-origin');

    const allowed = await decide(cookie, await page.text(), 'allow');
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

    const listed = await listTools(passes.access_token);
    expect(listed.status).toBe(200);
    // Which tools each role sees is tools.proof.test.ts's job. This one is there for every signed-in person.
    const { result } = (await listed.json()) as { result: { tools: { name: string }[] } };
    expect(result.tools.map(({ name }) => name)).toContain('runsheet_me');

    expect((await revoke.POST(form('/api/mcp-auth/revoke', { token: passes.access_token }))).status).toBe(200);
    expect((await listTools(passes.access_token)).status).toBe(401);

    expect(loggedWith([code, passes.access_token, passes.refresh_token, verifier, ...ABOUT_THE_PERSON])).toEqual([]);
  });

  it('asks for consent for an assistant on this computer, at http://127.0.0.1', async () => {
    const url = new NextRequest(`${ORIGIN}/?redirect_uri=${encodeURIComponent(RETURN_ADDRESS)}`).url;
    expect(new URL(url).searchParams.get('redirect_uri')).toBe('http://localhost:4567/callback');

    const { cookie, page } = await consentPage(await registered(), randomBytes(32).toString('base64url'));
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).not.toContain('This request cannot be used');
    const allowed = await decide(cookie, html, 'allow');
    expect(allowed.headers.get('location')).toMatch(/^http:\/\/127\.0\.0\.1:4567\/callback\?/);
  });

  it('gives no pass while no step is open', async () => {
    delete process.env.APP_MCP_STEPS;
    const answer = await start(await registered(), randomBytes(32).toString('base64url'));
    expect(answer.status).toBe(503);
    expect(answer.headers.get('location')).toBeNull();
    expect(formOf(await answer.text())).toBeNull();
  });

  it('asks a signed-out person to sign in, with the way back to the page', async () => {
    signedIn.user = null;
    const { at, page } = await consentPage(await registered(), randomBytes(32).toString('base64url'));
    expect(page.status).toBe(302);
    const back = `${at.slice(ORIGIN.length)}&back=1`;
    expect(page.headers.get('location')).toBe(`${ORIGIN}/api/auth/login?returnTo=${encodeURIComponent(back)}`);
  });

  it('cancels without a code', async () => {
    const { cookie, page } = await consentPage(await registered(), randomBytes(32).toString('base64url'));
    const cancelled = await decide(cookie, await page.text(), 'cancel');
    const back = new URL(cancelled.headers.get('location')!);
    expect([back.searchParams.get('error'), back.searchParams.get('code')]).toEqual(['access_denied', null]);
  });

  it.each([
    ['has no access', { down: false, staff: false }, 403],
    ['cannot be read from Rock', { down: true, staff: true }, 503],
  ])('gives no code to a person who %s by the time they press Allow', async (_what, state, status) => {
    const { cookie, page } = await consentPage(await registered(), randomBytes(32).toString('base64url'));
    const html = await page.text();
    Object.assign(rockState, state);
    const answer = await decide(cookie, html, 'allow');
    expect(answer.status).toBe(status);
    expect(answer.headers.get('location')).toBeNull();
    expect(loggedWith([cookie.split('=')[1], formOf(html)!.fields.token, ...ABOUT_THE_PERSON])).toEqual([]);
  });
});
