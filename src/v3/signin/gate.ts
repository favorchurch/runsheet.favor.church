import 'server-only';

import { getServerSession } from '@/auth0-hooks/server/getServerSession';
import { resolvePageUser } from '@/components/auth/resolvePageUser';
import { logAccessDenial } from '@/lib/accessDiagnostics';
import { getAccessGateState } from '@/lib/permissions';
import { redirect } from 'next/navigation';
import { signInHref } from './returnTo';
import type { AuthUser } from '@/types/AuthUser';

/**
 * Access gate for every V3 screen, resolved on the server per request.
 * - signedOut: no Auth0 session (or the session check itself failed).
 * - failed: signed in, but Rock did not answer the access lookup. Retry is safe.
 * - ineligible: signed in, and this person is not on a team in Rock.
 * - allowed: a runsheet role, or an active Ministry Team membership. SPEC section 5 replaces the
 *   old "Volunteer Portal" landing with Home and Roster, so team volunteers without a runsheet
 *   role are let into the shell; each screen and server action still authorizes its own data.
 */
export type V3Gate =
  | { state: 'signedOut' }
  | { state: 'failed' | 'ineligible'; email?: string }
  | { state: 'allowed'; user: AuthUser };

function errorName(err: unknown): string {
  if (err && typeof err === 'object') {
    if ('name' in err && typeof err.name === 'string') return err.name;
    if (err.constructor?.name) return err.constructor.name;
  }
  return 'Error';
}

/**
 * `onSignedIn` is called once the session is known to be there and before Rock is asked, so a caller can
 * put something on screen while the access lookup runs. It is never called for a signed-out visitor.
 */
export async function resolveV3Gate({ onSignedIn }: { onSignedIn?: () => void } = {}): Promise<V3Gate> {
  let session = null;
  try {
    session = await getServerSession();
  } catch (err) {
    console.warn(`[v3 gate] Auth0 session check failed: ${errorName(err)}`);
  }
  if (!session?.user) return { state: 'signedOut' };
  onSignedIn?.();

  const user = await resolvePageUser(session.user);
  const gate = getAccessGateState(user);
  if (gate === 'allowed' || gate === 'volunteer-landing') return { state: 'allowed', user };

  logAccessDenial(user, gate);
  const email = user.email || user.contact?.email || undefined;
  return { state: gate === 'resolution-failed' ? 'failed' : 'ineligible', email };
}

/**
 * For every (v3) page and its server data loads. The (v3) layout is not re-rendered on client
 * navigation between sibling pages, so a page must re-check the gate itself: it returns the
 * allowed user, or sends anyone else to /signin, which shows the signed-out, failed or no-access
 * state and comes back to `returnTo` once let in.
 */
export async function requireV3User(returnTo: string): Promise<AuthUser> {
  const gate = await resolveV3Gate();
  if (gate.state === 'allowed') return gate.user;
  redirect(signInHref(returnTo));
}
