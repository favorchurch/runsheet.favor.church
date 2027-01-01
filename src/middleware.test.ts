import { NextRequest } from 'next/server';
import { APP_MAJOR_VERSION_COOKIE, CURRENT_APP_MAJOR_VERSION } from '@/lib/appVersionCookie';
import { loginHref, REQUEST_PATH_HEADER, safeReturnTo } from '@/v3/signin/returnTo';
import { VERSION_RETURN_COOKIE } from '@/v3/signin/signInFlow';
import { openPath } from '@/v3/browser-link/openPath';
import { config, middleware } from './middleware';

const ORIGINAL_BASE = process.env.AUTH0_BASE_URL;

function req(url: string, init: { headers?: Record<string, string> } = {}) {
  return new NextRequest(url, { headers: init.headers });
}

/** The request headers NextResponse.next({ request }) forwards to the app. */
function forwarded(res: Response, name: string): string | null {
  return res.headers.get(`x-middleware-request-${name}`);
}

afterEach(() => {
  if (ORIGINAL_BASE === undefined) delete process.env.AUTH0_BASE_URL;
  else process.env.AUTH0_BASE_URL = ORIGINAL_BASE;
});

describe('middleware', () => {
  beforeEach(() => {
    process.env.AUTH0_BASE_URL = 'https://runsheet.example.test';
  });

  it('forwards the requested path and query to server layouts', () => {
    const res = middleware(req('https://runsheet.example.test/services/42?view=Band'));
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(forwarded(res, REQUEST_PATH_HEADER)).toBe('/services/42?view=Band');
  });

  it('overwrites a path header sent by the client', () => {
    const res = middleware(
      req('https://runsheet.example.test/roster', { headers: { [REQUEST_PATH_HEADER]: '//evil.example' } }),
    );
    expect(forwarded(res, REQUEST_PATH_HEADER)).toBe('/roster');
  });

  it('sets the major version cookie when the browser has none', () => {
    const res = middleware(req('https://runsheet.example.test/'));
    expect(res.headers.get('set-cookie')).toContain(`${APP_MAJOR_VERSION_COOKIE}=`);
  });

  it('does not set the cookie again once the browser has the current value', () => {
    // A Set-Cookie on every response makes Next treat each server action as one that changed cookies:
    // the action answer carries a page render and the client drops its router cache, which looped Home.
    const res = middleware(
      req('https://runsheet.example.test/', {
        headers: { cookie: `${APP_MAJOR_VERSION_COOKIE}=${CURRENT_APP_MAJOR_VERSION}`, 'next-action': 'abc' },
      }),
    );
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('x-middleware-set-cookie')).toBeNull();
  });

  it('adds no gate to the fixture gallery: /dev/v3 passes straight through', () => {
    const res = middleware(req('https://runsheet.example.test/dev/v3/M01'));
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
  });

  it('keeps the canonical host redirect', () => {
    const res = middleware(req('https://other.example.test/roster?x=1'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('https://runsheet.example.test/roster?x=1');
  });

  it.each([
    ['itself', 'document'],
    ['through the offline worker', 'empty'],
  ])('signs out once on a major version mismatch and keeps the page the browser opened %s', (_how, dest) => {
    const res = middleware(
      req('https://runsheet.example.test/services/42?view=Band', {
        headers: { cookie: `${APP_MAJOR_VERSION_COOKIE}=0`, 'sec-fetch-dest': dest, 'sec-fetch-mode': 'navigate' },
      }),
    );
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get('location')!);
    expect(location.pathname).toBe('/api/auth/logout');
    expect(res.cookies.get(VERSION_RETURN_COOKIE)?.value).toBe('/services/42?view=Band');
    const kept = res.headers.getSetCookie().find((cookie) => cookie.startsWith(`${VERSION_RETURN_COOKIE}=`));
    expect(kept).toMatch(/Path=\/;.*Max-Age=300;.*HttpOnly;.*SameSite=lax/i);
  });

  it.each([
    ['Home, where everyone comes back to anyway', '/', {}],
    ['the sign-in page', '/signin?returnTo=%2Froster', {}],
    ['a page loaded ahead or the data of one', '/roster', { 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors' }],
    ['a path too long for a cookie', `/services/1?q=${'%26'.repeat(1500)}`, {}],
  ])('keeps no page for %s, and still signs out', (_what, path, headers) => {
    const res = middleware(req(`https://runsheet.example.test${path}`, { headers: { cookie: `${APP_MAJOR_VERSION_COOKIE}=0`, ...headers } }));
    expect(new URL(res.headers.get('location')!).pathname).toBe('/api/auth/logout');
    expect(res.cookies.get(VERSION_RETURN_COOKIE)).toBeUndefined();
  });

  it('keeps no page on any other request', () => {
    const res = middleware(req('https://runsheet.example.test/roster', { headers: { cookie: `${APP_MAJOR_VERSION_COOKIE}=${CURRENT_APP_MAJOR_VERSION}` } }));
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('refreshes the version cookie on the logout redirect so a stale cookie cannot loop', () => {
    const first = middleware(
      req('https://runsheet.example.test/services', { headers: { cookie: `${APP_MAJOR_VERSION_COOKIE}=1` } }),
    );
    expect(first.status).toBe(307);
    const setCookie = first.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${APP_MAJOR_VERSION_COOKIE}=${CURRENT_APP_MAJOR_VERSION}`);

    // The browser keeps that cookie, so the request that returns from logout passes through.
    const returned = middleware(
      req('https://runsheet.example.test/services', {
        headers: { cookie: `${APP_MAJOR_VERSION_COOKIE}=${CURRENT_APP_MAJOR_VERSION}` },
      }),
    );
    expect(returned.status).toBe(200);
    expect(returned.headers.get('location')).toBeNull();
  });

  it('treats an unreadable version cookie as stale and replaces it once', () => {
    const res = middleware(
      req('https://runsheet.example.test/', { headers: { cookie: `${APP_MAJOR_VERSION_COOKIE}=garbage` } }),
    );
    expect(res.status).toBe(307);
    expect(res.headers.get('set-cookie')).toContain(`${APP_MAJOR_VERSION_COOKIE}=${CURRENT_APP_MAJOR_VERSION}`);
  });

  it('does not run on API routes, so Auth0 login and logout are untouched', () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    expect(matcher.test('/api/auth/login')).toBe(false);
    expect(matcher.test('/signin')).toBe(true);
    expect(matcher.test('/dev/v3/M01')).toBe(true);
  });
});

describe("Facebook's in-app browser", () => {
  const APP = 'https://runsheet.example.test';
  const FACEBOOK = { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 [FBAN/FBIOS;FBAV/500.0.0;FBBV/1]' };
  const matcher = new RegExp(`^${config.matcher[0]}$`);

  beforeEach(() => {
    process.env.AUTH0_BASE_URL = APP;
  });

  it('is sent to the page on opening it elsewhere, with a path of this site and signed out or not', () => {
    const res = middleware(req(`${APP}/services/42?view=Band`, { headers: FACEBOOK }));
    expect(res.status).toBe(307);
    const to = new URL(res.headers.get('location')!);
    expect(to.origin + to.pathname).toBe(`${APP}/redirect`);
    expect(to.searchParams.get('to')).toBe('/services/42?view=Band');
    expect(openPath(to.searchParams.get('to')!)).toBe('/services/42?view=Band');
  });

  it('is not sent on from that page, so it cannot go round', () => {
    const { pathname } = new URL(middleware(req(`${APP}/roster`, { headers: FACEBOOK })).headers.get('location')!);
    expect(matcher.test('/roster')).toBe(true);
    expect(matcher.test(pathname)).toBe(false);
    // What the page itself shows is served there as well.
    for (const asset of ['/_next/static/chunks/main.js', '/_next/image', '/img/favorlogo-black-on-transparent.png', '/v3/logo/runsheet-lockup.svg', '/v3/logo/runsheet-icon.svg']) expect(matcher.test(asset)).toBe(false);
    expect(matcher.test('/v3/other')).toBe(true);
  });

  it('leaves every other browser alone', () => {
    const res = middleware(req(`${APP}/roster`, { headers: { 'user-agent': 'Mozilla/5.0 (iPhone) Version/18.0 Mobile/15E148 Safari/604.1' } }));
    expect(res.headers.get('location')).toBeNull();
  });
});

describe('middleware legacy channel links', () => {
  const BASE = 'https://runsheet.example.test';

  beforeEach(() => {
    process.env.AUTH0_BASE_URL = BASE;
  });

  it.each([
    ['/248', '/legacy-link/248'],
    ['/248?view=bulk', '/legacy-link/248?view=bulk'],
    ['/2147483647', '/legacy-link/2147483647'],
    ['/%32%34%38', '/legacy-link/248'],
  ])('rewrites the channel id address %s to %s', (path, rewritten) => {
    const res = middleware(req(`${BASE}${path}`));
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-middleware-rewrite')).toBe(`${BASE}${rewritten}`);
  });

  it.each([
    '/legacy-link/abc',
    '/legacy-link/0123',
    '/legacy-link/2147483648',
    '/legacy-link/248',
    '/legacy-link/%32%34%38',
    '/legacy-link/248/extra',
    '/legacy-link/a/b',
    '/legacy-link/%E0%A4%A',
    '/legacy%2Dlink/abc',
  ])('sends %s to /legacy-link, which answers 404 with the Not Found page', (path) => {
    const res = middleware(req(`${BASE}${path}`));
    expect(res.headers.get('x-middleware-rewrite')).toBe(`${BASE}/legacy-link`);
    expect(forwarded(res, REQUEST_PATH_HEADER)).toBe(path);
  });

  it('forwards the address the person typed, query included, not the legacy page path', () => {
    const res = middleware(req(`${BASE}/248?view=bulk`));
    expect(res.headers.get('x-middleware-rewrite')).toBe(`${BASE}/legacy-link/248?view=bulk`);
    expect(forwarded(res, REQUEST_PATH_HEADER)).toBe('/248?view=bulk');
  });

  it('sets the version cookie on a rewrite when the browser lacks the current value', () => {
    const res = middleware(req(`${BASE}/248`));
    expect(res.headers.get('x-middleware-rewrite')).toBe(`${BASE}/legacy-link/248`);
    expect(res.headers.get('set-cookie')).toContain(`${APP_MAJOR_VERSION_COOKIE}=${CURRENT_APP_MAJOR_VERSION}`);
  });

  it('does not set the version cookie again on a rewrite once the browser has it', () => {
    const res = middleware(
      req(`${BASE}/248`, { headers: { cookie: `${APP_MAJOR_VERSION_COOKIE}=${CURRENT_APP_MAJOR_VERSION}` } }),
    );
    expect(res.headers.get('x-middleware-rewrite')).toBe(`${BASE}/legacy-link/248`);
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('keeps the canonical host redirect ahead of the rewrite', () => {
    const res = middleware(req('https://other.example.test/248'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`${BASE}/248`);
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
  });

  it('keeps the logout redirect ahead of the rewrite on a major version mismatch', () => {
    const res = middleware(req(`${BASE}/248`, { headers: { cookie: `${APP_MAJOR_VERSION_COOKIE}=0` } }));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/api/auth/logout');
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
  });

  it.each([
    '/2147483648',
    '/0123',
    '/abc',
    '/services/248',
    '/services/248/unknown',
    '/%E0%A4%A',
    '/legacy%2Dlink/%E0%A4%A',
  ])(
    'does not rewrite %s, which passes on as before',
    (path) => {
      const res = middleware(req(`${BASE}${path}`));
      expect(res.headers.get('x-middleware-rewrite')).toBeNull();
      expect(res.headers.get('x-middleware-next')).toBe('1');
      expect(forwarded(res, REQUEST_PATH_HEADER)).toBe(path);
    },
  );
});

describe.each([
  ['consent', '/connect-ai/allow?request=abc123&back=1'],
  ['confirm', '/connect-ai/confirm/abc123?back=1'],
])('middleware on the %s page', (_name, AT) => {
  const BASE = 'https://runsheet.example.test';
  const stale = { cookie: `${APP_MAJOR_VERSION_COOKIE}=0` };
  const facebook = { 'user-agent': 'Mozilla/5.0 [FBAN/FBIOS;FBAV/1.0]' };
  const call = (url: string, method: 'GET' | 'POST', headers: Record<string, string> = {}) =>
    middleware(new NextRequest(url, { method, headers }));

  beforeEach(() => {
    process.env.AUTH0_BASE_URL = BASE;
  });

  it.each(['GET', 'POST'] as const)('keeps the query and the method through the host redirect (%s)', (method) => {
    const res = call(`https://other.example.test${AT}`, method);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(`${BASE}${AT}`);
  });

  it.each(['GET', 'POST'] as const)('is not sent to sign out by an old version cookie, and leaves that cookie (%s)', (method) => {
    const res = call(`${BASE}${AT}`, method, stale);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(forwarded(res, REQUEST_PATH_HEADER)).toBe(AT);
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it.each(['GET', 'POST'] as const)('stays in an in-app browser, which holds the cookie of the request (%s)', (method) => {
    const res = call(`${BASE}${AT}`, method, { ...stale, ...facebook });
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
  });

  it('still asks an in-app browser to open any other page elsewhere', () => {
    const res = call(`${BASE}/roster`, 'GET', facebook);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/redirect');
  });

  it('is a path sign-in returns to', () => {
    expect(safeReturnTo(AT)).toBe(AT);
    expect(loginHref(AT)).toBe(`/api/auth/login?returnTo=${encodeURIComponent(AT)}`);
  });

  it.each([
    '/connect-ai/allowed',
    '/connect-ai/confirm',
    '/connect-ai/confirms/abc123',
    '/connect-ai/confirm/abc123/more',
  ])('keeps the version check for every other page (%s)', (path) => {
    const res = call(`${BASE}${path}`, 'GET', stale);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/api/auth/logout');
  });
});
