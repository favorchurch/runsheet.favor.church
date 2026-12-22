import { isChannelId } from '@/app/legacy-link/channelId';
import {
  APP_MAJOR_VERSION_COOKIE,
  CURRENT_APP_MAJOR_VERSION,
  hasMajorVersionMismatch,
  setCurrentMajorVersionCookie,
} from '@/lib/appVersionCookie';
import { CLEAR_ALL_COOKIES_QUERY_PARAM } from '@/lib/logoutCookies';
import { REQUEST_PATH_HEADER } from '@/v3/signin/returnTo';
import { NextRequest, NextResponse } from 'next/server';

export const config = {
  // `.well-known` is excluded so the Favor App association files are always served
  // as plain 200s: Apple and Google reject any redirect (canonical host, version cookie).
  matcher: ['/((?!_next|api|images|img|icon\\.png|favicon\\.ico|redirect|\\.well-known).*)'],
};

function getExpectedUrl(): URL | null {
  return process.env.AUTH0_BASE_URL ? new URL(process.env.AUTH0_BASE_URL) : null;
}

function buildLogoutUrl(req: NextRequest, expectedUrl: URL | null): URL {
  const logoutUrl = new URL('/api/auth/logout', expectedUrl?.origin ?? req.nextUrl.origin);
  logoutUrl.searchParams.set(CLEAR_ALL_COOKIES_QUERY_PARAM, '1');
  logoutUrl.searchParams.set('returnTo', `${req.nextUrl.pathname}${req.nextUrl.search}`);

  return logoutUrl;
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

  const redirectUrl = new URL(expectedUrl.origin + '/redirect');
  redirectUrl.searchParams.set('to', req.nextUrl.href);

  return NextResponse.redirect(redirectUrl, 307);
}

/** The legacy runsheet page for a one-part channel-id address (/248), or null for any other path. */
function legacyLinkUrl(req: NextRequest): URL | null {
  let channelId: string;
  try {
    channelId = decodeURIComponent(req.nextUrl.pathname.slice(1));
  } catch {
    return null; // malformed percent-encoding is never a channel id
  }
  if (!isChannelId(channelId)) return null;

  const url = req.nextUrl.clone();
  url.pathname = `/legacy-link/${channelId}`;
  return url;
}

export function middleware(req: NextRequest) {
  // This middleware performs no authentication or authorization; authentication
  // and route access gates are enforced by page components and server actions via
  // requireServerSession() / getRockSession() and the (v3) layout gate. /dev/v3 gets no extra
  // gate here: its own guard (isFixtureGalleryEnabled) answers notFound() in production.
  const expectedUrl = getExpectedUrl();

  const canonicalRedirect = maybeRedirectToCanonicalHost(req, expectedUrl);
  if (canonicalRedirect) return canonicalRedirect;

  const facebookRedirect = maybeRedirectFacebookApp(req, expectedUrl);
  if (facebookRedirect) return facebookRedirect;

  const cookieMajorVersion = req.cookies.get(APP_MAJOR_VERSION_COOKIE)?.value;
  if (hasMajorVersionMismatch(cookieMajorVersion)) {
    // Refresh the version cookie on the redirect itself. Logout never touches it, and this branch
    // is the only place it is rewritten, so without this the request that comes back from logout
    // still carries the stale value and redirects to logout again, forever.
    const logout = NextResponse.redirect(buildLogoutUrl(req, expectedUrl), 307);
    setCurrentMajorVersionCookie(logout);
    return logout;
  }

  // Server layouts cannot read the URL, so pass the requested path on for the sign-in return path.
  // Always overwritten here: a client-sent value is never trusted.
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set(REQUEST_PATH_HEADER, `${req.nextUrl.pathname}${req.nextUrl.search}`);

  // A one-part channel id is a legacy runsheet link. It is rewritten, not redirected, to the page that sends
  // it on to /services/[channelId], so the address in the browser stays the one the person typed.
  const legacyUrl = legacyLinkUrl(req);
  const response = legacyUrl
    ? NextResponse.rewrite(legacyUrl, { request: { headers: requestHeaders } })
    : NextResponse.next({ request: { headers: requestHeaders } });
  // Only when the browser lacks the current value. A Set-Cookie on every response made Next treat each
  // server action as one that changed cookies: its answer carried a fresh render of the page and the
  // client dropped its router cache, so Home re-ran its mount effects and looped.
  if (cookieMajorVersion !== CURRENT_APP_MAJOR_VERSION) setCurrentMajorVersionCookie(response);

  return response;
}
