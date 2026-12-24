import 'server-only';

import { ROCK_API_URL } from '@/constants/server';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { rockResolveAccess } from '@/server-actions/internal/rockResolveAccess';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import type { Authentication } from './chat-app';

const ROCK_TIMEOUT_MS = 10_000;
const MAX_TOKEN_LENGTH = 8_192;

/** The bearer token, when it at least has the shape of a sign-in token that has not run out. Rock decides whether it is real. */
function bearerToken(request: Request, now = Date.now()): string | null {
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token || token.length > MAX_TOKEN_LENGTH) return null;
  try {
    const { exp } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { exp?: unknown };
    return typeof exp === 'number' && exp * 1000 > now ? token : null;
  } catch {
    return null;
  }
}

/** Asks Rock whose token this is, with that token and nothing else. Null when Rock does not accept it. */
async function personOf(token: string): Promise<number | null> {
  const response = await fetch(`${ROCK_API_URL}/People/GetCurrentPerson`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(ROCK_TIMEOUT_MS),
    cache: 'no-store',
    redirect: 'error',
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Rock answered ${response.status} to who is calling`);
  const id: unknown = ((await response.json()) as { Id?: unknown } | null)?.Id;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Someone Rock has named and nothing more: no role, no campus. What their access is worked out as. */
const namedOnly = (personId: number): CallerSession => ({
  contact: { id: personId, firstName: '', lastName: '', nickName: '', fullName: '', email: '', campusId: null },
  rolesMap: {},
  access: {
    campusIds: [],
    runsheetCampuses: [],
    runsheetEditCampuses: [],
    connectLeaderGroupIds: [],
    regionalLeaderSections: [],
    clusterHeadSections: [],
    departmentHeadSections: [],
  },
  personId,
  personIds: [personId],
});

/**
 * Who is calling, worked out again for every message: Rock names the person from their own token, then the app's own
 * policy resolves what they may see, as it does for a signed-in browser. No email fallback, no session cache, and what
 * is about this person is read from Rock itself, so leaving a team ends access on the next message.
 */
export async function authenticateCaller(request: Request): Promise<Authentication<CallerSession>> {
  const token = bearerToken(request);
  if (!token) return { refuse: 401 };
  const personId = await personOf(token);
  if (personId === null) return { refuse: 401 };
  const resolved = await runAsCaller(namedOnly(personId), () => rockResolveAccess([personId], undefined, { noCache: true }));
  // The resolver answers an unknown or inactive person with an empty profile rather than an error.
  if (resolved.contact.id !== personId) return { refuse: 403 };
  const session: CallerSession = { ...resolved, personId, personIds: [personId] };
  if (assertRunsheetViewAccess(session).allowed) return { caller: session };
  // The resolver grants nothing when it cannot read the roster. That is an outage, not an answer about this person.
  if (resolved.rosterLookupFailed) throw new Error('The roster could not be read');
  return { refuse: 403 };
}
