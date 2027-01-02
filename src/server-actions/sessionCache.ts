/**
 * Hybrid session cache for resolved user authorization.
 *
 * Stores the `CachedSession` payload (Rock contact, role map, and accessible
 * sections/groups) keyed by Rock personId so `getRockSession` doesn't re-resolve
 * access from Rock on every request. Writes always hit the in-memory NodeCache;
 * when Redis is enabled they additionally read/write Redis with a TTL, so the
 * cache survives across serverless instances. Invalidated on logout/profile change.
 */
import 'server-only';

import { createHash } from 'crypto';
import NodeCache from 'node-cache';
import { REDIS_KEY_PREFIX } from '@/constants/server';
import { clampCacheTtlSeconds } from '@/lib/cacheTtl';
import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';
import type { AccessDiagnostics } from '@/lib/accessDiagnostics';
import type { AuthAccess, AuthContact, AuthRolesMap } from '@/types/AuthUser';

/** Resolved authorization for a user, cached per Rock personId. */
export interface CachedSession {
  contact: AuthContact;
  rolesMap: AuthRolesMap;
  access: AuthAccess;
  isMinistryTeamVolunteer?: boolean;
  rosterLookupFailed?: boolean;
  accessDiagnostics?: AccessDiagnostics;
}

/** Authorization revocation window; never allow configuration to exceed five minutes. */
export const SESSION_TTL_SECONDS = Math.min(
  300,
  clampCacheTtlSeconds(process.env.SESSION_CACHE_TTL || '300', 300, 1),
);
const CHECK_PERIOD = 600;

const localCache = new NodeCache({ stdTTL: SESSION_TTL_SECONDS, checkperiod: CHECK_PERIOD });

/**
 * The single key builder for the session cache. `getSessionCache`,
 * `setSessionCache`, and `invalidateRockSession` (in `getRockSession.ts`)
 * must all derive their key through this helper, from the same
 * `(primaryId, unionIds)` pair, or invalidation silently stops evicting what
 * a read/write actually touched.
 *
 * `unionIds` is the full authorization id set (primary included). When it is
 * just the primary id — an ungated session, or a claim-less/rejected claim —
 * the digest is the fixed string `none`, so ungated sessions keep the single
 * stable key they always had. Otherwise the digest is a short SHA-256 over
 * the sorted, deduped union set, so two different id-sets sharing one
 * primary id land in different cache entries.
 */
export function sessionCacheKey(primaryId: number, unionIds: number[]): string {
  const sortedUnion = [...new Set(unionIds)].sort((a, b) => a - b);
  const isPrimaryOnly = sortedUnion.length === 0 || (sortedUnion.length === 1 && sortedUnion[0] === primaryId);
  const digest = isPrimaryOnly
    ? 'none'
    : createHash('sha256').update(sortedUnion.join(',')).digest('hex').slice(0, 12);
  return `${REDIS_KEY_PREFIX}session:v8:${primaryId}:${digest}`;
}

/** Read a cached session; falls back to Redis when enabled, otherwise in-memory only. Returns `undefined` on miss. */
export async function getSessionCache(primaryId: number, unionIds: number[]): Promise<CachedSession | undefined> {
  const key = sessionCacheKey(primaryId, unionIds);
  if (!isRedisEnabled()) {
    return localCache.get<CachedSession>(key);
  }

  try {
    const raw = await redisCommand<string>(['GET', key]);
    if (!raw) return undefined;

    const parsed = JSON.parse(raw) as CachedSession;
    localCache.set(key, parsed);
    return parsed;
  } catch (error) {
    console.warn('[session-cache] read failed', error);
    return undefined;
  }
}

/** Write/refresh a cached session in both NodeCache and (if enabled) Redis with the <=5m TTL. */
export async function setSessionCache(primaryId: number, unionIds: number[], data: CachedSession): Promise<void> {
  const key = sessionCacheKey(primaryId, unionIds);
  localCache.set(key, data);

  if (!isRedisEnabled()) {
    return;
  }

  try {
    await redisCommand(['SETEX', key, SESSION_TTL_SECONDS, JSON.stringify(data)]);
  } catch (error) {
    console.warn('[session-cache] write failed', error);
  }
}

/** Evict a cached session (logout / profile change) from NodeCache and Redis. */
export async function clearSessionCache(primaryId: number, unionIds: number[]): Promise<void> {
  const key = sessionCacheKey(primaryId, unionIds);
  localCache.del(key);

  if (!isRedisEnabled()) {
    return;
  }

  try {
    await redisCommand(['DEL', key], { mustArrive: true });
  } catch (error) {
    console.warn('[session-cache] delete failed', error);
  }
}

/** Clear all in-memory cached sessions. */
export function flushLocalSessionCache(): void {
  localCache.flushAll();
}
