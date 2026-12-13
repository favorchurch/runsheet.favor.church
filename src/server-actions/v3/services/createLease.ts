import 'server-only';

import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';

/**
 * A short lease that lets one request at a time create a given service.
 *
 * Each claim carries a unique token. The holder renews it while it works and
 * releases it with compare-and-delete, so a lease that expired and was claimed
 * by someone else is never extended or deleted by the old holder. When Redis
 * is configured but cannot answer, the claim fails closed: without the shared
 * lock, two instances could both write to Rock. With no Redis configured the
 * lease is held in this instance's memory.
 */
export const LEASE_TTL_MS = 60_000;
const RENEW_EVERY_MS = LEASE_TTL_MS / 3;

const RENEW_SCRIPT =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('PEXPIRE', KEYS[1], ARGV[2]) else return 0 end";
const RELEASE_SCRIPT =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end";

const memory = new Map<string, { token: string; until: number }>();

export interface Lease {
  /** True while this request still holds the lease; extends it. Check before each write. */
  renew(): Promise<boolean>;
  /** Stops renewing and deletes the lease if it is still ours. */
  release(): Promise<void>;
}

export type LeaseClaim = { status: 'held'; lease: Lease } | { status: 'busy' } | { status: 'unavailable' };

function newToken(): string {
  return globalThis.crypto.randomUUID();
}

async function renewOnce(key: string, token: string): Promise<boolean> {
  if (isRedisEnabled()) {
    return Number(await redisCommand<number>(['EVAL', RENEW_SCRIPT, 1, key, token, LEASE_TTL_MS])) === 1;
  }
  const entry = memory.get(key);
  if (!entry || entry.token !== token || entry.until <= Date.now()) return false;
  entry.until = Date.now() + LEASE_TTL_MS;
  return true;
}

async function releaseOnce(key: string, token: string): Promise<void> {
  if (isRedisEnabled()) {
    await redisCommand(['EVAL', RELEASE_SCRIPT, 1, key, token]);
    return;
  }
  if (memory.get(key)?.token === token) memory.delete(key);
}

export async function claimLease(key: string): Promise<LeaseClaim> {
  const token = newToken();
  if (isRedisEnabled()) {
    const set = await redisCommand<string>(['SET', key, token, 'NX', 'PX', LEASE_TTL_MS]);
    if (set !== 'OK') {
      // SET NX answers null both when the key is held and when Redis is down; EXISTS tells them apart.
      const exists = await redisCommand<number>(['EXISTS', key]);
      return Number(exists) === 1 ? { status: 'busy' } : { status: 'unavailable' };
    }
  } else {
    const held = memory.get(key);
    if (held && held.until > Date.now()) return { status: 'busy' };
    memory.set(key, { token, until: Date.now() + LEASE_TTL_MS });
  }

  let lost = false;
  const timer = setInterval(() => {
    renewOnce(key, token)
      .then((ok) => {
        if (!ok) lost = true;
      })
      .catch(() => {
        lost = true;
      });
  }, RENEW_EVERY_MS);
  (timer as { unref?: () => void }).unref?.();

  return {
    status: 'held',
    lease: {
      async renew() {
        if (lost) return false;
        const ok = await renewOnce(key, token).catch(() => false);
        if (!ok) lost = true;
        return ok;
      },
      async release() {
        clearInterval(timer);
        await releaseOnce(key, token).catch(() => undefined);
      },
    },
  };
}
