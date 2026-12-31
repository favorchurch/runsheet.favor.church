/**
 * @jest-environment node
 *
 * The real route handler and the real Auth0 SDK. Only the network is replaced: a local server stands
 * in for the Auth0 tenant (discovery, keys, token exchange).
 */
import { createSign, generateKeyPairSync } from 'crypto';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { NextRequest, type NextResponse } from 'next/server';
import { APP_MAJOR_VERSION_COOKIE } from '@/lib/appVersionCookie';
import { middleware } from '@/middleware';
import { ATTEMPT_COOKIE, SIGNED_OUT_COOKIE, VERSION_RETURN_COOKIE } from '@/v3/signin/signInFlow';

const mockAfter: (() => unknown)[] = [];
jest.mock('next/server', () => ({ ...jest.requireActual('next/server'), after: (work: () => unknown) => void mockAfter.push(work) }));
const mockTell = jest.fn(async () => undefined);
jest.mock('@/mcp/signedIn', () => ({ tellAssistantsOfSignIn: (...args: unknown[]) => mockTell(...(args as [])) }));

const APP = 'https://runsheet.example.test';
const CLIENT_ID = 'test-client';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

let server: Server;
let issuer: string;
let tenantDown = false;
let nonce = '';

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

function idToken(): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: `${issuer}/`, aud: CLIENT_ID, sub: 'auth0|1', email: 'mara@example.test', nonce, iat: now, exp: now + 600 };
  const body = `${b64({ alg: 'RS256', typ: 'JWT', kid: 'k1' })}.${b64(claims)}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(privateKey).toString('base64url')}`;
}

beforeAll(async () => {
  server = createServer((req, res) => {
    const json = (status: number, value: object) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (tenantDown) return json(503, { error: 'unavailable' });
    if (req.url === '/.well-known/openid-configuration') {
      return json(200, {
        issuer: `${issuer}/`,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/oauth/token`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'],
        id_token_signing_alg_values_supported: ['RS256'],
      });
    }
    if (req.url === '/jwks') return json(200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' }] });
    if (req.url === '/oauth/token') return json(200, { access_token: 'at', id_token: idToken(), token_type: 'Bearer', expires_in: 600 });
    return json(404, {});
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, {
    AUTH0_SECRET: 'a-test-secret-that-is-at-least-32-characters',
    AUTH0_BASE_URL: APP,
    AUTH0_ISSUER_BASE_URL: issuer,
    AUTH0_CLIENT_ID: CLIENT_ID,
    AUTH0_CLIENT_SECRET: 'test-client-secret',
  });
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const logs: string[] = [];
beforeEach(() => {
  tenantDown = false;
  logs.length = 0;
  for (const method of ['log', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, method).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(' ')));
  }
});
afterEach(() => jest.restoreAllMocks());

/** A fresh handler, so the SDK has no cached tenant from another test. */
async function get(path: string, cookies: Record<string, string> = {}): Promise<NextResponse> {
  const { GET } = await import('../[auth0]/route');
  const cookie = Object.entries(cookies)
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const req = new NextRequest(`${APP}${path}`, { headers: cookie ? { cookie } : {} });
  const auth0 = new URL(req.url).pathname.split('/').pop()!;
  return GET(req, { params: Promise.resolve({ auth0 }) });
}

beforeEach(() => jest.resetModules());

const location = (res: NextResponse) => res.headers.get('location')!;
const setCookie = (res: NextResponse, name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));

/** Starts a sign-in and returns what the browser holds and what Auth0 was asked. */
async function startSignIn(path: string) {
  const res = await get(path);
  const authorize = new URL(location(res));
  nonce = authorize.searchParams.get('nonce')!;
  const cookies = Object.fromEntries(res.cookies.getAll().map((c) => [c.name, c.value]));
  return { res, authorize, state: authorize.searchParams.get('state')!, cookies };
}

describe('GET /api/auth/login', () => {
  it('sends the visitor to Auth0 and remembers the attempt with its return path', async () => {
    const { res, authorize } = await startSignIn('/api/auth/login?returnTo=%2Fservices%2F42%3Fview%3DBand');
    expect(res.status).toBe(302);
    expect(authorize.origin).toBe(issuer);
    expect(res.cookies.get(ATTEMPT_COOKIE)?.value).toBe('/services/42?view=Band');
    expect(setCookie(res, ATTEMPT_COOKIE)).toMatch(/Path=\/;.*Max-Age=300;.*HttpOnly;.*SameSite=lax/i);
    expect(setCookie(res, ATTEMPT_COOKIE)).not.toMatch(/Secure/i);
    // The SDK's own transaction cookie survives beside it.
    expect(res.cookies.get('auth_verification')?.value).toBeTruthy();
  });

  it('marks the cookie Secure in production', async () => {
    const env = process.env.NODE_ENV;
    Object.assign(process.env, { NODE_ENV: 'production' });
    try {
      expect(setCookie(await get('/api/auth/login'), ATTEMPT_COOKIE)).toMatch(/; Secure/i);
    } finally {
      Object.assign(process.env, { NODE_ENV: env });
    }
  });

  it.each(['https://evil.example/x', '//evil.example', '/\\evil.example', '/signin?returnTo=/x'])(
    'keeps %s out of the attempt cookie',
    async (returnTo) => {
      const res = await get(`/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`);
      expect(res.cookies.get(ATTEMPT_COOKIE)?.value).toBe('/');
    },
  );

  it('still sets a cookie the browser will keep for a very long return path', async () => {
    const res = await get(`/api/auth/login?returnTo=${encodeURIComponent(`/services/1?q=${'&'.repeat(1500)}`)}`);
    expect(res.cookies.get(ATTEMPT_COOKIE)?.value).toBe('/');
    expect(setCookie(res, ATTEMPT_COOKIE)!.length).toBeLessThan(4096);
  });

  it('asks for a fresh sign-in only for the fixed flag, and never passes a query value to Auth0', async () => {
    expect((await startSignIn('/api/auth/login?fresh=1')).authorize.searchParams.get('prompt')).toBe('login');
    for (const path of ['/api/auth/login', '/api/auth/login?fresh=none', '/api/auth/login?prompt=none']) {
      expect((await startSignIn(path)).authorize.searchParams.has('prompt')).toBe(false);
    }
  });

  it('goes to /signin with problem=failed when Auth0 cannot be reached, keeping the return path', async () => {
    tenantDown = true;
    const res = await get('/api/auth/login?returnTo=%2Froster');
    expect(res.status).toBe(302);
    expect(location(res)).toBe('/signin?returnTo=%2Froster&problem=failed');
    expect(res.cookies.get(ATTEMPT_COOKIE)?.value).toBe('/roster');
    expect(logs).toEqual(['[auth] LoginHandlerError']);
  });
});

describe('GET /api/auth/callback', () => {
  it('signs in, clears the signed-out cookie and leaves the attempt cookie alone', async () => {
    const { state, cookies } = await startSignIn('/api/auth/login?returnTo=%2Froster');
    const res = await get(`/api/auth/callback?code=abc&state=${state}`, { ...cookies, [SIGNED_OUT_COOKIE]: '1' });
    expect(res.status).toBe(302);
    expect(location(res)).toBe(`${APP}/roster`);
    expect(res.cookies.get('appSession')?.value).toBeTruthy();
    expect(setCookie(res, SIGNED_OUT_COOKIE)).toMatch(/^runsheet_signed_out=;.*Max-Age=0/);
    expect(setCookie(res, ATTEMPT_COOKIE)).toBeUndefined();
  });

  it('passes the sign-in on to the assistant connections after the answer, only while their switch is open', async () => {
    for (const setting of [undefined, 'on']) {
      mockAfter.length = 0;
      if (setting) process.env.APP_MCP = setting;
      try {
        const { state, cookies } = await startSignIn('/api/auth/login');
        const res = await get(`/api/auth/callback?code=abc&state=${state}`, cookies);
        expect(res.cookies.get('appSession')?.value).toBeTruthy();
      } finally {
        delete process.env.APP_MCP;
      }
      expect(mockTell).not.toHaveBeenCalled();
      expect(mockAfter).toHaveLength(setting ? 1 : 0);
    }
    await mockAfter[0]();
    expect(mockTell).toHaveBeenCalledWith(expect.objectContaining({ sub: 'auth0|1' }));
  });

  it('goes to problem=denied when Auth0 refused, with the return path from the attempt cookie', async () => {
    const { state, cookies } = await startSignIn('/api/auth/login?returnTo=%2Fservices%2F42');
    const res = await get(
      `/api/auth/callback?error=access_denied&error_description=secret%20mara%40example.test&state=${state}`,
      { ...cookies, [SIGNED_OUT_COOKIE]: '1' },
    );
    expect(res.status).toBe(302);
    expect(location(res)).toBe('/signin?returnTo=%2Fservices%2F42&problem=denied');
    expect(setCookie(res, SIGNED_OUT_COOKIE)).toBeUndefined();
    expect(logs).toEqual(['[auth] CallbackHandlerError']);
  });

  it.each([
    ['another Auth0 error', (state: string) => `error=login_required&error_description=secret&state=${state}`],
    ['a state that does not match', () => 'code=abc&state=other'],
    ['no state', () => 'code=abc'],
  ])('goes to problem=failed for %s', async (_name, query) => {
    const { state, cookies } = await startSignIn('/api/auth/login');
    const res = await get(`/api/auth/callback?${query(state)}`, cookies);
    expect(location(res)).toBe('/signin?problem=failed');
    expect(logs).toEqual(['[auth] CallbackHandlerError']);
  });

  it('answers a stale callback URL with /signin, not a bare 400', async () => {
    const res = await get('/api/auth/callback?code=abc&state=old', { [ATTEMPT_COOKIE]: '/roster' });
    expect(res.status).toBe(302);
    expect(location(res)).toBe('/signin?returnTo=%2Froster&problem=failed');
  });

  it.each(['https://evil.example', '//evil.example', '/\\evil.example'])(
    'never redirects off this origin for a forged attempt cookie %s',
    async (forged) => {
      const res = await get('/api/auth/callback?code=abc&state=old', { [ATTEMPT_COOKIE]: forged });
      expect(location(res)).toBe('/signin?problem=failed');
    },
  );
});

describe('GET /api/auth/logout', () => {
  async function session() {
    const { state, cookies } = await startSignIn('/api/auth/login');
    const res = await get(`/api/auth/callback?code=abc&state=${state}`, cookies);
    return { appSession: res.cookies.get('appSession')!.value };
  }

  it('sets the signed-out cookie for 30 days and ends the session', async () => {
    const res = await get('/api/auth/logout', await session());
    expect(res.status).toBe(302);
    expect(setCookie(res, SIGNED_OUT_COOKIE)).toMatch(/Path=\/;.*Max-Age=2592000;.*HttpOnly;.*SameSite=lax/i);
    expect(setCookie(res, 'appSession')).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);
  });

  it('sets it without a session too', async () => {
    const res = await get('/api/auth/logout');
    expect(res.status).toBe(302);
    expect(res.cookies.get(SIGNED_OUT_COOKIE)?.value).toBe('1');
  });

  it('answers a failed logout with an error status, not with the sign-in page', async () => {
    const cookies = await session();
    jest.resetModules(); // drop the SDK's cached tenant, or logout never asks it
    tenantDown = true;
    const res = await get('/api/auth/logout', cookies);
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(res.headers.get('location')).toBeNull();
    expect(setCookie(res, SIGNED_OUT_COOKIE)).toBeUndefined();
    expect(logs).toEqual(['[auth] LogoutHandlerError']);
  });

  it('does not set it for the version-change logout the middleware sends', async () => {
    const redirect = middleware(
      new NextRequest(`${APP}/roster`, { headers: { cookie: `${APP_MAJOR_VERSION_COOKIE}=0` } }),
    );
    const url = new URL(redirect.headers.get('location')!);
    const res = await get(`${url.pathname}${url.search}`, await session());
    expect(res.status).toBe(302);
    expect(setCookie(res, SIGNED_OUT_COOKIE)).toBeUndefined();
    expect(setCookie(res, 'appSession')).toBeDefined();
    // The page to come back to outlives this sign-out, and is no address the sign-out goes to.
    expect(redirect.cookies.get(VERSION_RETURN_COOKIE)?.value).toBe('/roster');
    expect(setCookie(res, VERSION_RETURN_COOKIE)).toBeUndefined();
    expect(location(res)).not.toContain('roster');
  });

  it('drops the page to come back to at the next login and when the person signs out', async () => {
    const held = { [VERSION_RETURN_COOKIE]: '/roster' };
    expect(setCookie(await get('/api/auth/login?returnTo=%2Froster', held), VERSION_RETURN_COOKIE)).toMatch(/^runsheet_version_return=;.*Max-Age=0/);
    expect(setCookie(await get('/api/auth/logout', held), VERSION_RETURN_COOKIE)).toMatch(/^runsheet_version_return=;.*Max-Age=0/);
    expect(setCookie(await get('/api/auth/login'), VERSION_RETURN_COOKIE)).toBeUndefined();
  });
});
