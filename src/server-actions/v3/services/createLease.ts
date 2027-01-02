import 'server-only';

import { randomUUID } from 'node:crypto';
import { REDIS_KEY_PREFIX } from '@/constants/server';
import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';

/**
 * A short lease that lets one request at a time create a given service.
 *
 * Each claim carries a unique token. The holder renews it while it works and
 * releases it with compare-and-delete, so a lease that expired and was claimed
 * by someone else is never extended or deleted by the old holder. When Redis
 * is configured but cannot answer, the claim fails closed: without the shared
 * lock, two instances could both write to Rock. With no Redis configured the
 * lease is held in this instance's memory. The key gets this deployment's Redis prefix here, so callers pass it without.
 */
export const LEASE_TTL_MS = 60_000;
const RENEW_EVERY_MS = LEASE_TTL_MS / 3;

const RENEW_SCRIPT =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('PEXPIRE', KEYS[1], ARGV[2]) else return 0 end";
const RELEASE_SCRIPT =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end";

const memory = new Map<string, { token: string; until: number }>();

export interface Lease {
  /**
   * 'ok' only when Redis (or memory) confirms this request still holds the lease; extends it. Check before
   * each write. 'lost' is final; 'unknown' means Redis did not answer.
   */
  renew(): Promise<RenewResult>;
  /** Stops renewing and deletes the lease if it is still ours. */
  release(): Promise<void>;
}

export type LeaseClaim = { status: 'held'; lease: Lease } | { status: 'busy' } | { status: 'unavailable' };

function newToken(): string {
  return randomUUID();
}

/** 'lost' is certain (gone or someone else's); 'unknown' means Redis did not answer. */
export type RenewResult = 'ok' | 'lost' | 'unknown';

async function renewOnce(key: string, token: string): Promise<RenewResult> {
  if (isRedisEnabled()) {
    const result = await redisCommand<number>(['EVAL', RENEW_SCRIPT, 1, key, token, LEASE_TTL_MS]).catch(() => null);
    if (result === null) return 'unknown';
    return Number(result) === 1 ? 'ok' : 'lost';
  }
  const entry = memory.get(key);
  if (!entry || entry.token !== token || entry.until <= Date.now()) return 'lost';
  entry.until = Date.now() + LEASE_TTL_MS;
  return 'ok';
}

/** A fresh instance's Redis client connects lazily, so a null answer gets a few short retries. */
const CLAIM_ATTEMPTS = 3;
const CLAIM_RETRY_MS = 150;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function releaseOnce(key: string, token: string): Promise<void> {
  if (isRedisEnabled()) {
    await redisCommand(['EVAL', RELEASE_SCRIPT, 1, key, token], { mustArrive: true });
    return;
  }
  if (memory.get(key)?.token === token) memory.delete(key);
}

export async function claimLease(name: string): Promise<LeaseClaim> {
  const key = `${REDIS_KEY_PREFIX}${name}`;
  const token = newToken();
  if (isRedisEnabled()) {
    for (let attempt = 1; ; attempt++) {
      // A rejected command counts as no answer: retried, then unavailable, never thrown to the caller.
      const set = await redisCommand<string>(['SET', key, token, 'NX', 'PX', LEASE_TTL_MS], { undo: ['EVAL', RELEASE_SCRIPT, 1, key, token] }).catch(() => null);
      if (set === 'OK') break;
      // SET NX answers null both when the key is held and when Redis is down; GET tells them apart. Our own
      // token means a SET that Redis applied but whose answer was lost: the lease is ours.
      const holder = await redisCommand<string>(['GET', key]).catch(() => null);
      if (holder === token) break;
      if (holder !== null) return { status: 'busy' };
      if (attempt >= CLAIM_ATTEMPTS) {
        // An applied but unanswered SET must not leave the service locked until the lease expires.
        await releaseOnce(key, token).catch(() => undefined);
        return { status: 'unavailable' };
      }
      await pause(CLAIM_RETRY_MS);
    }
  } else {
    const held = memory.get(key);
    if (held && held.until > Date.now()) return { status: 'busy' };
    memory.set(key, { token, until: Date.now() + LEASE_TTL_MS });
  }

  // Only a certain loss is final; a missed answer is retried on the next tick.
  let lost = false;
  const timer = setInterval(() => {
    renewOnce(key, token)
      .then((result) => {
        if (result === 'lost') lost = true;
      })
      .catch(() => undefined);
  }, RENEW_EVERY_MS);
  (timer as { unref?: () => void }).unref?.();

  return {
    status: 'held',
    lease: {
      async renew() {
        if (lost) return 'lost';
        // Before a write only a confirmed renewal counts; an unanswered one fails closed for this write.
        const result = await renewOnce(key, token).catch((): RenewResult => 'unknown');
        if (result === 'lost') lost = true;
        return result;
      },
      async release() {
        clearInterval(timer);
        await releaseOnce(key, token).catch(() => undefined);
      },
    },
  };
}
