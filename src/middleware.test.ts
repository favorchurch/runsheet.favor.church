import { NextRequest } from 'next/server';
import { APP_MAJOR_VERSION_COOKIE, CURRENT_APP_MAJOR_VERSION } from '@/lib/appVersionCookie';
import { REQUEST_PATH_HEADER } from '@/v3/signin/returnTo';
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

  it('keeps the logout redirect on a major version mismatch, returning to the same path', () => {
    const res = middleware(
      req('https://runsheet.example.test/services', { headers: { cookie: `${APP_MAJOR_VERSION_COOKIE}=0` } }),
    );
    expect(res.status).toBe(307);
    const location = new URL(res.headers.get('location')!);
    expect(location.pathname).toBe('/api/auth/logout');
    expect(location.searchParams.get('returnTo')).toBe('/services');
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
