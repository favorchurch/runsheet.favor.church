/**
 * The Roster badge's number, kept per person for a short time (issue 654), so opening pages does not read
 * Rock again for it. In Redis when it is on (shared by every server instance), else in this instance's memory.
 *
 * Each number is kept with the person's version. An answer moves the version, so a read that was already
 * under way when the person answered can never bring the old number back.
 */
import 'server-only';

import NodeCache from 'node-cache';
import { REDIS_KEY_PREFIX } from '@/constants/server';
import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';

export const ROSTER_COUNT_TTL_SECONDS = 300;
/** Longer than a number is kept, so a version that starts over never matches one. */
const VERSION_TTL_SECONDS = ROSTER_COUNT_TTL_SECONDS * 12;

export interface KeptCount {
  count: number;
  /** ISO time of the Rock read. */
  readAt: string;
}

export interface CountSlot {
  /** Null when the cache cannot be reached: nothing is kept then. */
  version: string | null;
  kept: KeptCount | null;
}

const local = new NodeCache({ checkperiod: 600 });
const countKey = (personId: number) => `${REDIS_KEY_PREFIX}roster-count:v1:${personId}`;
const versionKey = (personId: number) => `${countKey(personId)}:version`;

export function clearRosterCountsForTests(): void {
  local.flushAll();
}

/** The number kept for this person, if any, and the version to keep a new one under. Ask before reading Rock. */
export async function openRosterCount(personId: number): Promise<CountSlot> {
  const keys = [versionKey(personId), countKey(personId)];
  const found = isRedisEnabled()
    ? await redisCommand<Array<string | null>>(['MGET', ...keys])
    : keys.map((key) => local.get<string>(key) ?? null);
  if (!found) return { version: null, kept: null };
  const version = found[0] ?? '0';
  try {
    const entry = found[1] ? (JSON.parse(found[1]) as KeptCount & { version: string }) : null;
    return { version, kept: entry?.version === version ? { count: entry.count, readAt: entry.readAt } : null };
  } catch {
    return { version, kept: null };
  }
}

export async function keepRosterCount(personId: number, version: string | null, kept: KeptCount): Promise<void> {
  if (version === null) return;
  const value = JSON.stringify({ ...kept, version });
  if (isRedisEnabled()) await redisCommand(['SETEX', countKey(personId), ROSTER_COUNT_TTL_SECONDS, value]);
  else local.set(countKey(personId), value, ROSTER_COUNT_TTL_SECONDS);
}

/** After an answer: what is kept, and what any read already under way would keep, no longer counts. */
export async function dropRosterCount(personId: number): Promise<void> {
  const key = versionKey(personId);
  if (isRedisEnabled()) {
    await redisCommand(['INCR', key], { mustArrive: true });
    await redisCommand(['EXPIRE', key, VERSION_TTL_SECONDS], { mustArrive: true });
  } else {
    local.set(key, String(Number(local.get<string>(key) ?? '0') + 1), VERSION_TTL_SECONDS);
  }
}
