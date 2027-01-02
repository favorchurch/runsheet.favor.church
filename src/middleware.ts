import { isChannelId } from '@/app/legacy-link/channelId';
import {
  APP_MAJOR_VERSION_COOKIE,
  CURRENT_APP_MAJOR_VERSION,
  hasMajorVersionMismatch,
  setCurrentMajorVersionCookie,
} from '@/lib/appVersionCookie';
import { CLEAR_ALL_COOKIES_QUERY_PARAM } from '@/lib/logoutCookies';
import { OPEN_IN_BROWSER_PATH } from '@/v3/browser-link/openPath';
import { REQUEST_PATH_HEADER, safeReturnTo } from '@/v3/signin/returnTo';
import { MAX_ENCODED_RETURN_TO, VERSION_RETURN_COOKIE, VERSION_RETURN_COOKIE_SECONDS } from '@/v3/signin/signInFlow';
import { NextRequest, NextResponse } from 'next/server';

export const config = {
  // `.well-known` is excluded so the Favor App association files are always served
  // as plain 200s: Apple and Google reject any redirect (canonical host, version cookie).
  // `v3/logo` holds pictures: a redirect would break them on the page Facebook's in-app browser is sent to.
  // `mcp` is excluded because assistants post to it: a redirect would drop the message, and it uses no cookie.
  matcher: ['/((?!_next|api|images|img|v3/logo/|icon\\.png|favicon\\.ico|redirect|\\.well-known|mcp$).*)'],
};

function getExpectedUrl(): URL | null {
  return process.env.AUTH0_BASE_URL ? new URL(process.env.AUTH0_BASE_URL) : null;
}

function buildLogoutUrl(req: NextRequest, expectedUrl: URL | null): URL {
  const logoutUrl = new URL('/api/auth/logout', expectedUrl?.origin ?? req.nextUrl.origin);
  logoutUrl.searchParams.set(CLEAR_ALL_COOKIES_QUERY_PARAM, '1');

  return logoutUrl;
}

const requestedPath = (req: NextRequest) => `${req.nextUrl.pathname}${req.nextUrl.search}`;

/**
 * Keeps the open page for the sign-in that follows the version sign-out. Only a page being opened: one
 * loaded ahead, or the data of a page, is not where the person is. The mode tells them apart, not the
 * destination: a page opened through the offline worker arrives with an empty destination.
 */
function rememberOpenPage(req: NextRequest, response: NextResponse): void {
  const mode = req.headers.get('sec-fetch-mode');
  if (req.method !== 'GET' || (mode && mode !== 'navigate')) return;
  const path = safeReturnTo(requestedPath(req));
  if (path === '/' || encodeURIComponent(path).length > MAX_ENCODED_RETURN_TO) return;
  response.cookies.set(VERSION_RETURN_COOKIE, path, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: VERSION_RETURN_COOKIE_SECONDS,
  });
}

function maybeRedirectToCanonicalHost(req: NextRequest, expectedUrl: URL | null): NextResponse | null {
  if (!expectedUrl) return null;

  const url = new URL(req.url);
  if (url.origin === expectedUrl.origin) return null;

  return NextResponse.redirect(expectedUrl.origin + url.pathname + url.search, 307);
}

function maybeRedirectFacebookApp(req: NextRequest, expectedUrl: URL | null): NextResponse | null {
  if (!expectedUrl) return null;

  const ua = req.headers.get('user-agent') || '';
  const isFacebookApp = ua.includes('FBAN') && ua.includes('FBAV');
  if (!isFacebookApp) return null;

  const redirectUrl = new URL(expectedUrl.origin + OPEN_IN_BROWSER_PATH);
  redirectUrl.searchParams.set('to', requestedPath(req));

  return NextResponse.redirect(redirectUrl, 307);
}

const LEGACY_LINK = '/legacy-link';

/** Where a person allows an assistant. Its query names the request, and its form is posted back to it. */
const CONSENT_PATH = '/connect-ai/allow';

/** Where a person says yes to a change an assistant asked for. Its form is posted back to it. */
const CONFIRM_PATH = /^\/connect-ai\/confirm\/[^/]+$/;

/** The request, rewritten to another path with its query kept. */
function rewriteTo(req: NextRequest, pathname: string): URL {
  const url = req.nextUrl.clone();
  url.pathname = pathname;
  return url;
}

/**
 * The rewrite for a request, or null when it is not rewritten. Every address under /legacy-link/ goes to
 * /legacy-link, which has no page, so Next answers 404 with the finished Not Found page. A one-part channel
 * id (/248) goes to the legacy page. The path is decoded once, so encoded forms are caught too.
 */
function legacyLinkUrl(req: NextRequest): URL | null {
  const { pathname } = req.nextUrl;
  let path: string;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Malformed encoding is no channel id. A raw /legacy-link/ address still goes to /legacy-link.
    return pathname.startsWith(`${LEGACY_LINK}/`) ? rewriteTo(req, LEGACY_LINK) : null;
  }
  if (path.startsWith(`${LEGACY_LINK}/`)) return rewriteTo(req, LEGACY_LINK);
  if (isChannelId(path.slice(1))) return rewriteTo(req, `${LEGACY_LINK}/${path.slice(1)}`);
  return null;
}

export function middleware(req: NextRequest) {
  // This middleware performs no authentication or authorization; authentication
  // and route access gates are enforced by page components and server actions via
  // requireServerSession() / getRockSession() and the (v3) layout gate. /dev/v3 gets no extra
  // gate here: its own guard (isFixtureGalleryEnabled) answers notFound() in production.
  const expectedUrl = getExpectedUrl();

  const canonicalRedirect = maybeRedirectToCanonicalHost(req, expectedUrl);
  if (canonicalRedirect) return canonicalRedirect;

  const { pathname } = req.nextUrl;
  const assistantPage = pathname === CONSENT_PATH || CONFIRM_PATH.test(pathname);

  // Not on those two pages: their request is tied to the browser that opened it, and a posted form would be lost.
  const facebookRedirect = assistantPage ? null : maybeRedirectFacebookApp(req, expectedUrl);
  if (facebookRedirect) return facebookRedirect;

  // Not on those two pages: the sign-out drops the path to come back to, and the cookie that ties the request to this
  // browser. The version cookie is left as it is there, so the next page of the website still makes the check.
  const cookieMajorVersion = req.cookies.get(APP_MAJOR_VERSION_COOKIE)?.value;
  if (!assistantPage && hasMajorVersionMismatch(cookieMajorVersion)) {
    // Refresh the version cookie on the redirect itself. Logout never touches it, and this branch
    // is the only place it is rewritten, so without this the request that comes back from logout
    // still carries the stale value and redirects to logout again, forever.
    const logout = NextResponse.redirect(buildLogoutUrl(req, expectedUrl), 307);
    setCurrentMajorVersionCookie(logout);
    rememberOpenPage(req, logout);
    return logout;
  }

  // Server layouts cannot read the URL, so pass the requested path on for the sign-in return path.
  // Always overwritten here: a client-sent value is never trusted.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set(REQUEST_PATH_HEADER, requestedPath(req));

  // Legacy runsheet links are rewritten, not redirected, so the address in the browser stays the one the
  // person typed: a one-part channel id goes to the page that sends it on to /services/[channelId], and any
  // other /legacy-link/ address goes to /legacy-link, which has no page.
  const legacyUrl = legacyLinkUrl(req);
  const response = legacyUrl
    ? NextResponse.rewrite(legacyUrl, { request: { headers: requestHeaders } })
    : NextResponse.next({ request: { headers: requestHeaders } });
  // Only when the browser lacks the current value. A Set-Cookie on every response made Next treat each
  // server action as one that changed cookies: its answer carried a fresh render of the page and the
  // client dropped its router cache, so Home re-ran its mount effects and looped.
  if (!assistantPage && cookieMajorVersion !== CURRENT_APP_MAJOR_VERSION) setCurrentMajorVersionCookie(response);

  return response;
}
