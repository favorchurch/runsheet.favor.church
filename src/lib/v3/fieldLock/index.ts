import 'server-only';

import { randomUUID } from 'crypto';
import { REDIS_KEY_PREFIX } from '@/constants/server';
import { isRedisEnabled, redisCommand, type RedisCommandOptions } from '@/server-actions/internal/redisClient';

/** Redis SET NX coordinates instances; the in-process lock is only the fallback when Redis is not configured. */
const TTL_SECONDS = 60;
const RENEW_MS = 20000;
const WAIT_MS = 2000;
const RETRY_MS = 25;
const RELEASE_WAIT_MS = 2000;
const locks = new Map<string, { token: string; expires: number }>();
const RENEW = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end";
const RELEASE = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

async function boundedCommand<T>(command: Array<string | number>, waitMs: number, options?: RedisCommandOptions): Promise<T | null> {
  let timeout: ReturnType<typeof setTimeout>;
  const limit = new Promise<null>((resolve) => { timeout = setTimeout(() => resolve(null), waitMs); });
  try {
    return await Promise.race([redisCommand<T>(command, options).catch(() => null), limit]);
  } finally {
    clearTimeout(timeout!);
  }
}

async function claimRedis(key: string, token: string, deadline: number): Promise<boolean> {
  let expired = false;
  let timeout: ReturnType<typeof setTimeout>;
  const command = redisCommand<string>(['SET', key, token, 'NX', 'EX', TTL_SECONDS], { undo: ['EVAL', RELEASE, 1, key, token] }).then(async (result) => {
    if (result !== 'OK') return false;
    if (expired || Date.now() >= deadline) {
      await redisCommand(['EVAL', RELEASE, 1, key, token], { mustArrive: true });
      return false;
    }
    return true;
  });
  const limit = new Promise<false>((resolve) => {
    timeout = setTimeout(() => { expired = true; resolve(false); }, Math.max(0, deadline - Date.now()));
  });
  try {
    return await Promise.race([command, limit]);
  } finally {
    clearTimeout(timeout!);
  }
}

export type FieldLock = (() => Promise<void>) & { renew: () => Promise<boolean> };

export async function acquireFieldLock(channelId: number, itemId: number, field: string): Promise<FieldLock | null> {
  // `claimLease` puts the same prefix before the same name, so both kinds of lock hold each other off.
  const key = `${REDIS_KEY_PREFIX}runsheet:v3:field:${channelId}:${itemId}:${field}`;
  const redis = isRedisEnabled();
  const deadline = Date.now() + WAIT_MS;
  do {
    // A new token each time: giving back an earlier claim never touches a later one.
    const token = randomUUID();
    let acquired = false;
    if (redis) {
      acquired = await claimRedis(key, token, deadline);
    } else {
      const now = Date.now();
      if ((locks.get(key)?.expires ?? 0) <= now) {
        locks.set(key, { token, expires: now + TTL_SECONDS * 1000 });
        acquired = true;
      }
    }
    if (acquired) {
      let lost = false;
      const renew = async (): Promise<boolean> => {
        if (lost) return false;
        if (redis) {
          const deadline = Date.now() + TTL_SECONDS * 1000;
          const result = await boundedCommand<number>(['EVAL', RENEW, 1, key, token, TTL_SECONDS * 1000], TTL_SECONDS * 1000);
          if (result !== 1 || Date.now() >= deadline) lost = true;
        } else {
          const lock = locks.get(key);
          if (lock?.token === token && lock.expires > Date.now()) lock.expires = Date.now() + TTL_SECONDS * 1000;
          else lost = true;
        }
        return !lost;
      };
      const timer = setInterval(() => { void renew(); }, RENEW_MS);
      timer.unref?.();
      const release = async () => {
        clearInterval(timer);
        if (redis) await boundedCommand(['EVAL', RELEASE, 1, key, token], RELEASE_WAIT_MS, { mustArrive: true });
        else if (locks.get(key)?.token === token) locks.delete(key);
      };
      return Object.assign(release, { renew });
    }
    if (Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(RETRY_MS, deadline - Date.now())));
  } while (Date.now() < deadline);
  return null;
}
