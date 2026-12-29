/**
 * Has the browser delete this site's storage, for a Sign out whose own clear of the device did not finish
 * (issue 624). The header also deletes the unsaved drafts database, the unsaved edits and the look, text size
 * and other preferences on this device, so only a pressed Sign out calls this, in that rare case. Cookies are
 * the sign-out's to end. It reads no session, so it works for someone not signed in.
 *
 * Asked for in the background, never on a redirect: WebKit ignores the header on one.
 */
export function POST(request: Request): Response {
  // Another site must not be able to delete what this one keeps.
  const site = request.headers.get('sec-fetch-site');
  const own = site === null ? request.headers.get('origin') === new URL(request.url).origin : site === 'same-origin';
  if (!own) return new Response(null, { status: 403 });
  return new Response(null, { status: 204, headers: { 'Clear-Site-Data': '"storage"', 'Cache-Control': 'no-store' } });
}
