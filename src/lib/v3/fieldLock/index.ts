import 'server-only';

import { randomUUID } from 'crypto';
import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';

// Sized for three Rock calls at the shared client's 15-second request timeout.
const TTL_SECONDS = 60;
const WAIT_MS = 2000;
const RETRY_MS = 25;
const locks = new Map<string, { token: string; expires: number }>();
const RELEASE = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

export async function acquireFieldLock(channelId: number, itemId: number, field: string): Promise<(() => Promise<void>) | null> {
  const key = `runsheet:v3:field:${channelId}:${itemId}:${field}`;
  const token = randomUUID();
  const redis = isRedisEnabled();
  const deadline = Date.now() + WAIT_MS;
  do {
    let acquired = false;
    if (redis) {
      acquired = (await redisCommand<string>(['SET', key, token, 'NX', 'EX', TTL_SECONDS])) === 'OK';
    } else {
      const now = Date.now();
      if ((locks.get(key)?.expires ?? 0) <= now) {
        locks.set(key, { token, expires: now + TTL_SECONDS * 1000 });
        acquired = true;
      }
    }
    if (acquired) {
      return async () => {
        if (redis) await redisCommand(['EVAL', RELEASE, 1, key, token]);
        else if (locks.get(key)?.token === token) locks.delete(key);
      };
    }
    if (Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(RETRY_MS, deadline - Date.now())));
  } while (Date.now() < deadline);
  return null;
}
