import 'server-only';

import { signInIdentity } from '@/auth0-hooks/server/getRockSession';
import { rockResolveAccess } from '@/server-actions/internal/rockResolveAccess';
import { appMcpOpen } from './enabled';

/**
 * Tells the shared connector code who a website sign-in is now. A connected assistant of that sign-in then stops when it
 * was connected as somebody else, or 30 days after the last sign-in here. While the switch is off it does nothing.
 *
 * The person is worked out as the website does it, verified email included, so that it is the same person
 * `browserPerson` in `ports.ts` gives when an assistant is allowed. A failure never stops the sign-in: the connection is
 * then held to the sign-in before it, and to the 30 days.
 */
export async function tellAssistantsOfSignIn(user: Record<string, unknown>): Promise<void> {
  if (!appMcpOpen()) return;
  try {
    const { personId: claimed, unionPersonIds, email } = signInIdentity(user);
    const { contact } = await rockResolveAccess(unionPersonIds, email, { noCache: true });
    // The sign-in's other ids count only while the person is the one the sign-in itself names.
    const personIds = contact.id === claimed ? unionPersonIds : [contact.id];
    const { appMcp } = await import('./appMcp');
    await appMcp().signIn.signedIn({
      sub: String(user.sub ?? ''),
      personId: contact.id,
      personIds: contact.id > 0 ? personIds : [],
    });
  } catch {
    // No person or sign-in is named.
    console.error('[connect-ai] a website sign-in could not be passed to the assistant connections');
  }
}
