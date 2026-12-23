import { FRESH_SIGNIN_PARAM, type SignInProblem } from './signInFlow';

/** Request header the middleware sets to the requested path and query, for server layouts. */
export const REQUEST_PATH_HEADER = 'x-runsheet-path';

/**
 * Where to send someone after sign-in. Only same-site paths are kept: an absolute URL, a
 * protocol-relative "//host", a backslash trick ("/\\host") or a control character falls back to
 * Home, so the sign-in page can never be used to bounce people to another site.
 */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) < 32 || value.charCodeAt(i) === 127) return '/';
  }
  // Never loop back to the sign-in page itself.
  if (value === '/signin' || value.startsWith('/signin?') || value.startsWith('/signin/')) return '/';
  return value;
}

/** Auth0 login route with the return path; `fresh` makes Auth0 ask who is signing in again. */
export function loginHref(returnTo: string, { fresh = false }: { fresh?: boolean } = {}): string {
  const href = `/api/auth/login?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`;
  return fresh ? `${href}&${FRESH_SIGNIN_PARAM}=1` : href;
}

/** The sign-in page for a path that needs a session, with what went wrong if a sign-in just did. */
export function signInHref(returnTo: string, problem?: SignInProblem): string {
  const safe = safeReturnTo(returnTo);
  const query = [safe === '/' ? '' : `returnTo=${encodeURIComponent(safe)}`, problem ? `problem=${problem}` : '']
    .filter(Boolean)
    .join('&');
  return query ? `/signin?${query}` : '/signin';
}
