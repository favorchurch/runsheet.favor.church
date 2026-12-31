import 'server-only';

import { createHash } from 'node:crypto';
import { runsheetHomeCampus } from '@/lib/runsheetChannelAccess';
import type { AuthUser } from '@/types/AuthUser';

/** One text for one meaning: object keys and list entries are sorted, so their order never matters. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).sort().join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, nested]) => nested !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, nested]) => `${JSON.stringify(key)}:${canonical(nested)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const digest = (text: string) => createHash('sha256').update(text).digest('base64url');

/**
 * A digest of the person and everything that decides what they may see. A copy saved on the device
 * carries it, and is shown again only to a session with the same one. It is a hash, so the device
 * holds no readable access data. The part before the dot is of the person alone, so that a page can tell another person
 * from other access of the same one (readAccess.ts). Null when the session names no Rock person.
 */
export function viewerStamp(user: AuthUser | null | undefined): string | null {
  const personId = user?.contact?.id;
  if (!personId) return null;
  const sees = {
    personId,
    access: user.access,
    rolesMap: user.rolesMap,
    campusId: user.contact?.campusId,
    homeCampus: runsheetHomeCampus(user),
    // A failed roster lookup closes rostered-only access, and Ministry Team membership opens a screen.
    rosterLookupFailed: Boolean(user.rosterLookupFailed),
    ministryVolunteer: Boolean(user.isMinistryTeamVolunteer),
  };
  return `${digest(`person ${personId}`).slice(0, 10)}.${digest(canonical(sees))}`;
}
