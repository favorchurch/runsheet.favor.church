import { handleAuth, handleCallback, handleLogin, handleLogout, type AppRouteHandlerFnContext, type Session } from '@auth0/nextjs-auth0';
import { after, NextRequest, NextResponse } from 'next/server';
import { shouldClearAllCookies } from '@/lib/logoutCookies';
import { appMcpOpen } from '@/mcp/enabled';
import { tellAssistantsOfSignIn } from '@/mcp/signedIn';
import { safeReturnTo, signInHref } from '@/v3/signin/returnTo';
import {
  ATTEMPT_COOKIE,
  ATTEMPT_COOKIE_SECONDS,
  FRESH_SIGNIN_PARAM,
  MAX_ENCODED_RETURN_TO,
  SIGNED_OUT_COOKIE,
  SIGNED_OUT_COOKIE_SECONDS,
  VERSION_RETURN_COOKIE,
} from '@/v3/signin/signInFlow';

function setFlowCookie(response: NextResponse, name: string, value: string, maxAge: number): void {
  response.cookies.set(name, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  });
}

/** A dropped attempt cookie would not stop a loop, so a path too long for one is kept as Home. */
function rememberAttempt(req: NextRequest, response: NextResponse): void {
  const returnTo = safeReturnTo(req.nextUrl.searchParams.get('returnTo'));
  const kept = encodeURIComponent(returnTo).length > MAX_ENCODED_RETURN_TO ? '/' : returnTo;
  setFlowCookie(response, ATTEMPT_COOKIE, kept, ATTEMPT_COOKIE_SECONDS);
}

/**
 * A failed login or callback goes back to /signin with a reason, not to a bare error status. Only the
 * error name is logged: the rest can carry codes, state values and emails. The Location is relative,
 * so it cannot leave this origin.
 */
function onError(req: NextRequest, error: Error & { status?: number; cause?: unknown }): NextResponse {
  console.warn(`[auth] ${error.name}`);
  const route = req.nextUrl.pathname.split('/').pop();
  if (route !== 'login' && route !== 'callback') return new NextResponse(null, { status: error.status || 500 });

  const denied = (error.cause as { error?: string } | undefined)?.error === 'access_denied';
  const returnTo =
    route === 'callback' ? req.cookies.get(ATTEMPT_COOKIE)?.value : req.nextUrl.searchParams.get('returnTo');
  const location = signInHref(safeReturnTo(returnTo), denied ? 'denied' : 'failed');
  return new NextResponse(null, { status: 302, headers: { Location: location } });
}

/** Passes a finished sign-in on once the answer is out, so it never holds the sign-in up. */
function afterCallback(_req: NextRequest, session: Session): Session {
  if (appMcpOpen()) after(() => tellAssistantsOfSignIn(session.user));
  return session;
}

const authHandler = handleAuth({
  login: (req: NextRequest, ctx: AppRouteHandlerFnContext) =>
    handleLogin(req, ctx, {
      returnTo: '/',
      // A fixed value switched by a flag: nothing from the query is passed through to Auth0.
      ...(req.nextUrl.searchParams.get(FRESH_SIGNIN_PARAM) === '1' && { authorizationParams: { prompt: 'login' } }),
    }),
  callback: async (req: NextRequest, ctx: AppRouteHandlerFnContext) => {
    const response = (await handleCallback(req, ctx, { afterCallback })) as NextResponse;
    setFlowCookie(response, SIGNED_OUT_COOKIE, '', 0);
    return response;
  },
  logout: async (req: NextRequest, ctx: AppRouteHandlerFnContext) => {
    const response = (await handleLogout(req, ctx)) as NextResponse;
    // The version-change logout comes from the middleware: nobody asked to sign out.
    if (!shouldClearAllCookies(req)) {
      setFlowCookie(response, SIGNED_OUT_COOKIE, '1', SIGNED_OUT_COOKIE_SECONDS);
      setFlowCookie(response, VERSION_RETURN_COOKIE, '', 0);
    }
    return response;
  },
  onError,
});

export async function GET(req: NextRequest, ctx: { params: Promise<{ auth0: string }> }) {
  const params = await ctx.params;
  const response = (await authHandler(req, { params })) as NextResponse;
  // Every login request, failed ones included.
  if (params.auth0 === 'login') {
    rememberAttempt(req, response);
    // Its page is in this request by now. Left behind, it would also send a later sign-in there.
    if (req.cookies.has(VERSION_RETURN_COOKIE)) setFlowCookie(response, VERSION_RETURN_COOKIE, '', 0);
  }
  return response;
}
