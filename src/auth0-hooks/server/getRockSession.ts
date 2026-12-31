import 'server-only';
import { SignedOutError } from '@/lib/signedOut';

import { cache } from 'react';
import { timed } from '@/lib/perfTiming';
import {
  CloudflareBlockError,
  NoAccessError,
  NoRockPersonError,
  type ResolveResult,
  rockResolveAccess,
} from '@/server-actions/internal/rockResolveAccess';
import { clearSessionCache, getSessionCache, setSessionCache, type CachedSession } from '@/server-actions/sessionCache';
import { callerSession } from './callerSession';
import { ROCK_PERSON_FOUND_CLAIM, ROCK_PERSON_IDS_CLAIM, ROCK_PERSON_ID_CLAIM } from './claims';
import { getServerSession } from './getServerSession';

export type { ResolveResult, CachedSession };
export { NoRockPersonError, NoAccessError, CloudflareBlockError };

interface RockSession extends ResolveResult {
  personId: number;
  /**
   * The raw parsed `rock_person_ids` claim plus the effective person id —
   * **display/matching only, NEVER an authorization input.** It is deliberately
   * NOT gated on `personFound`/`email_verified`, so a session the app distrusted
   * can still populate it. Authorization uses the gated set built by
   * `buildUnionPersonIds` and passed to `rockResolveAccess`; read `rolesMap` and
   * `access` for anything access-related.
   */
  personIds: number[];
  /** The connected assistant acting for this person, as it names itself. Absent for the website. */
  assistant?: string;
}

function parseRockPersonIds(rawPersonIds: unknown, personId: number): number[] {
  if (
    Array.isArray(rawPersonIds) &&
    rawPersonIds.length > 0 &&
    rawPersonIds.every(
      (candidate): candidate is number =>
        typeof candidate === 'number' && Number.isInteger(candidate) && candidate > 0,
    )
  ) {
    return [...new Set(rawPersonIds)];
  }

  return personId > 0 ? [personId] : [];
}

function withEffectivePersonId(personIds: number[], effectivePersonId: number): number[] {
  if (effectivePersonId > 0 && !personIds.includes(effectivePersonId)) {
    return [...personIds, effectivePersonId];
  }

  return personIds;
}

/** The scalar `rock_person_id`/`rock_person_found` resolution shared by `getRockSession` and `invalidateRockSession`. */
function resolvePersonIdFromClaims(profile: Record<string, any>): { personId: number; personFound: unknown } {
  const personFound = profile[ROCK_PERSON_FOUND_CLAIM];
  const rawPersonId = profile[ROCK_PERSON_ID_CLAIM];
  let personId = 0;
  if (personFound !== false && rawPersonId != null) {
    const parsed = Number(rawPersonId);
    if (Number.isInteger(parsed) && parsed > 0) {
      personId = parsed;
    }
  }
  return { personId, personFound };
}

/**
 * Build the person-id set actually used for *authorization* (union of Rock
 * memberships). Gated on the same signal that governs the scalar id (a0cfeac
 * / G14): when the app distrusted the scalar id, the claimed id array must
 * not resurrect roles. Ungated resolution is exactly `[personId]` (or `[]`),
 * matching pre-union behavior one-for-one.
 *
 * When gated, the primary id is placed first explicitly:
 * `[personId, ...claimedPersonIds.filter(id => id !== personId)]`. The claim
 * arrives sorted ascending (post-login.js:677), not primary-first, so passing
 * it through unchanged would bind identity/ordering to the lowest household
 * id instead of the actual signed-in person.
 */
function buildUnionPersonIds(personId: number, personFound: unknown, claimedPersonIds: number[]): number[] {
  const isGated = personFound !== false && personId > 0;
  if (!isGated) {
    return personId > 0 ? [personId] : [];
  }
  return [personId, ...claimedPersonIds.filter((id) => id !== personId)];
}

/** What a sign-in's claims say about who it is: the inputs `rockResolveAccess` turns into a Rock person. */
export function signInIdentity(profile: Record<string, any>) {
  const { personId, personFound } = resolvePersonIdFromClaims(profile);
  const claimedPersonIds = parseRockPersonIds(profile[ROCK_PERSON_IDS_CLAIM], personId);
  // Authorization id set (may be `[personId]`/`[]` when ungated) — computed
  // once, used for the cache read, the Rock resolve call, and the cache
  // write, so all three agree on what was actually unioned.
  const unionPersonIds = buildUnionPersonIds(personId, personFound, claimedPersonIds);

  const rawEmail = typeof profile.email === 'string' ? profile.email.trim() : '';
  const emailVerifiedClaim = profile.email_verified;
  // Only an affirmatively verified claim admits the email fallback (G14). An
  // omitted or non-affirmative claim must NOT resolve: the fallback hands back
  // that Rock person's full rolesMap, so an unverified address matching a staff
  // email would inherit staff access. `'true'` covers IdPs that stringify the
  // claim; every other shape, absence included, fails closed.
  const isEmailVerified = emailVerifiedClaim === true || emailVerifiedClaim === 'true';
  const email = isEmailVerified ? rawEmail : '';
  return { personId, claimedPersonIds, unionPersonIds, email };
}

async function resolveRockSession(): Promise<RockSession> {
  const session = await getServerSession();
  if (!session?.user) {
    throw new SignedOutError();
  }

  const { personId, claimedPersonIds, unionPersonIds, email } = signInIdentity(session.user as Record<string, any>);

  // Check cache first if valid personId
  if (personId > 0) {
    const cached = await getSessionCache(personId, unionPersonIds);
    if (cached && (cached.contact?.id ?? 0) > 0) {
      // Mirror the cache-miss path's precedence (`resolved.contact.id || personId`).
      // Returning the bare claim scalar here made `session.personId` flip between
      // hit and miss whenever the primary id failed Rock's validity filter and the
      // verified-email fallback resolved a different household member: the miss
      // returned the person who actually resolved, the hit returned a scalar that
      // resolved to nobody. Same precedence on both paths, one answer. (#25)
      const cachedPersonId = cached.contact.id || personId;
      return {
        ...cached,
        personId: cachedPersonId,
        personIds: withEffectivePersonId(claimedPersonIds, cachedPersonId),
      };
    }
  }

  // Resolve from Rock API (with email fallback lookup)
  const resolved = await rockResolveAccess(unionPersonIds, email);
  const resolvedPersonId = resolved.contact.id || personId || 0;

  // The write MUST key on the same primaryId the read above used, or
  // invalidation and re-reads silently miss (the v4 bug: the write keyed on
  // `resolvedPersonId` while the read keyed on `personId`).
  //
  // We therefore only write when `personId > 0` — exactly the condition the
  // read at the top is gated on. On the pure email-fallback path
  // (`personId === 0`) there is deliberately NO write: nothing could ever read
  // that entry back, and `invalidateRockSession` cannot derive its key from the
  // claims either, so writing it would leave an unevictable entry serving
  // resolved access for the full TTL after logout.
  //
  // Never cache a degraded result either: a `partial` resolve dropped a
  // secondary id after a real fetch failure, so caching it would keep serving
  // an incomplete union for the rest of the TTL.
  // Never cache a failed person resolution (contact.id <= 0).
  if (personId > 0 && resolved.partial !== true && (resolved.contact?.id ?? 0) > 0) {
    await setSessionCache(personId, unionPersonIds, resolved);
  }

  return {
    ...resolved,
    personId: resolvedPersonId,
    personIds: withEffectivePersonId(claimedPersonIds, resolvedPersonId),
  };
}

// Per-request memo of `resolveRockSession`. React `cache()` scopes the memo to one
// server render or server action, so the layout gate and the page gate share a
// single Auth0 read and a single Rock resolve, and the next request starts empty.
// It is not the cross-request Redis cache (`sessionCache`), which stays as is.
// A failure is memoized for the request too, so a gate that already saw Rock
// fail does not retry Rock again within the same render.
const getRockSessionOncePerRequest = cache(() => timed('rock-session', resolveRockSession));

/**
 * Return the current user's Rock-backed portal session.
 *
 * Auth0 proves identity. If Post-Login claims are missing or if personId is 0,
 * it attempts email resolution against Rock API only when Auth0 has verified the
 * email claim. A verified email that is not found in Rock remains denied by the
 * access policy; authentication alone does not grant runsheet access.
 */
export function getRockSession(): Promise<RockSession> {
  const caller = callerSession();
  return caller ? Promise.resolve(caller) : getRockSessionOncePerRequest();
}

/**
 * Invalidate the cached session for the current user, forcing a re-resolve
 * on the next call to getRockSession().
 */
export async function invalidateRockSession(): Promise<void> {
  try {
    const session = await getServerSession();
    if (!session?.user) return;

    // Re-derive the same union set `getRockSession` would have written
    // with, through the same helper, so logout/profile-change clears the
    // key a session actually wrote instead of one nothing wrote.
    const { personId, unionPersonIds } = signInIdentity(session.user as Record<string, any>);
    if (personId > 0) {
      await clearSessionCache(personId, unionPersonIds);
    }
  } catch {
    // Silently ignore if session is unavailable
  }
}
