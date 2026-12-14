import type { V3PresenceEntry } from './types';

/** Presence expires without heartbeats within 45 seconds. */
export const PRESENCE_TTL_SECONDS = 45;
export const PRESENCE_TTL_MS = PRESENCE_TTL_SECONDS * 1000;

/**
 * Computes the ISO expiry timestamp for a presence heartbeat recorded at `nowMs`.
 */
export function computePresenceExpiry(nowMs: number = Date.now()): string {
  return new Date(nowMs + PRESENCE_TTL_MS).toISOString();
}

/**
 * Returns true if a presence entry has not expired and its last heartbeat is within
 * the 45-second TTL window.
 */
export function isPresenceActive(
  entry: Pick<V3PresenceEntry, 'lastHeartbeatAt' | 'expiresAt'>,
  nowMs: number = Date.now(),
): boolean {
  const expiresMs = Date.parse(entry.expiresAt);
  const heartbeatMs = Date.parse(entry.lastHeartbeatAt);
  if (!Number.isFinite(nowMs) || !Number.isFinite(expiresMs) || !Number.isFinite(heartbeatMs)) {
    return false;
  }
  if (expiresMs <= nowMs) {
    return false;
  }
  if (nowMs - heartbeatMs >= PRESENCE_TTL_MS) {
    return false;
  }
  return true;
}

/**
 * Filters a list of presence entries to only active entries at `nowMs`,
 * sorted by most recent heartbeat first.
 */
export function filterActivePresence(
  entries: V3PresenceEntry[],
  nowMs: number = Date.now(),
): V3PresenceEntry[] {
  return entries
    .filter((entry) => isPresenceActive(entry, nowMs))
    .sort((a, b) => Date.parse(b.lastHeartbeatAt) - Date.parse(a.lastHeartbeatAt));
}
