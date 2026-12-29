/**
 * The way out for a sign-out that could not empty the device (issue 624): the page's own store did not answer.
 * Clear-Site-Data has the browser delete everything it keeps for this site, the unsaved drafts and view choices
 * included, and only then load this page, which goes on to the sign-out. Cookies are left for the sign-out.
 *
 * A page and not a redirect: every browser with the header applies it to a document it is loading.
 */
const SIGN_OUT_PATH = '/api/auth/logout';

const PAGE = `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="refresh" content="0;url=${SIGN_OUT_PATH}">
<title>Signing out</title>
<a href="${SIGN_OUT_PATH}">Sign out</a>
`;

export function GET(request: Request): Response {
  // Another site must not be able to delete what this one keeps. A browser too old to say where the request
  // came from is let through, so that it can still sign out.
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin') return new Response(null, { status: 403 });
  return new Response(PAGE, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Clear-Site-Data': '"storage"',
    },
  });
}
