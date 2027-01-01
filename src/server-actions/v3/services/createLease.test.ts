import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { REDIS_KEY_PREFIX } from '@/constants/server';
import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';
import { claimLease, LEASE_TTL_MS } from './createLease';
import { fakeRedis } from './testRock';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(), redisCommand: jest.fn() }));

let redis: ReturnType<typeof fakeRedis>;

beforeEach(() => {
  jest.resetAllMocks();
  redis = fakeRedis();
  jest.mocked(redisCommand).mockImplementation(redis.command as never);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('claimLease with Redis', () => {
  beforeEach(() => {
    jest.mocked(isRedisEnabled).mockReturnValue(true);
  });

  it('gives each claim a unique token and lets only one holder in', async () => {
    const first = await claimLease('k');
    expect(first.status).toBe('held');
    const token = redis.state.store.get('k');
    expect(token).toMatch(/^[0-9a-f-]{36}$/);
    expect(await claimLease('k')).toEqual({ status: 'busy' });
    if (first.status === 'held') await first.lease.release();
    expect(redis.state.store.has('k')).toBe(false);
    const again = await claimLease('k');
    expect(again.status).toBe('held');
    expect(redis.state.store.get('k')).not.toBe(token);
    if (again.status === 'held') await again.lease.release();
  });

  it('never deletes or extends a newer holder\'s lease after its own expired', async () => {
    const old = await claimLease('k');
    // The old lease expires and another request takes the key.
    redis.state.store.delete('k');
    const fresh = await claimLease('k');
    expect(fresh.status).toBe('held');
    const freshToken = redis.state.store.get('k');

    if (old.status !== 'held') throw new Error('expected a lease');
    expect(await old.lease.renew()).toBe('lost');
    await old.lease.release();
    expect(redis.state.store.get('k')).toBe(freshToken);
    if (fresh.status === 'held') await fresh.lease.release();
  });

  it('fails closed when Redis is configured but not answering', async () => {
    redis.state.down = true;
    expect(await claimLease('k')).toEqual({ status: 'unavailable' });
  });

  it('fails a write while Redis is silent, but keeps the lease once Redis answers again', async () => {
    const claim = await claimLease('k');
    if (claim.status !== 'held') throw new Error('expected a lease');
    expect(await claim.lease.renew()).toBe('ok');
    redis.state.down = true;
    expect(await claim.lease.renew()).toBe('unknown');
    redis.state.down = false;
    expect(await claim.lease.renew()).toBe('ok');
    await claim.lease.release();
  });

  it('stays lost once another request holds the key, even if it frees it later', async () => {
    const claim = await claimLease('k');
    if (claim.status !== 'held') throw new Error('expected a lease');
    redis.state.store.set('k', 'other');
    expect(await claim.lease.renew()).toBe('lost');
    redis.state.store.delete('k');
    expect(await claim.lease.renew()).toBe('lost');
    await claim.lease.release();
  });

  it('does not give up after one missed background renewal', async () => {
    jest.useFakeTimers();
    const claim = await claimLease('k');
    if (claim.status !== 'held') throw new Error('expected a lease');
    redis.state.down = true;
    await jest.advanceTimersByTimeAsync(LEASE_TTL_MS / 3 + 1);
    redis.state.down = false;
    expect(await claim.lease.renew()).toBe('ok');
    await claim.lease.release();
  });

  it.each(['SET', 'GET'])('returns unavailable after its retries when Redis rejects %s', async (failing) => {
    jest.mocked(redisCommand).mockImplementation((async (cmd: Array<string | number>) => {
      if (cmd[0] === failing) throw new Error('ECONNRESET');
      return cmd[0] === 'SET' ? null : redis.command(cmd);
    }) as never);
    expect(await claimLease('k')).toEqual({ status: 'unavailable' });
    expect(jest.mocked(redisCommand).mock.calls.filter(([cmd]) => cmd[0] === 'SET')).toHaveLength(3);
  });

  it('holds the lease when Redis applied the SET but its answer was lost', async () => {
    jest.mocked(redisCommand).mockImplementation((async (cmd: Array<string | number>) => {
      const answer = await redis.command(cmd);
      if (cmd[0] === 'SET') throw new Error('ECONNRESET');
      return answer;
    }) as never);
    const claim = await claimLease('k');
    expect(claim.status).toBe('held');
    if (claim.status === 'held') await claim.lease.release();
    expect(redis.state.store.has('k')).toBe(false);
  });

  it('frees an applied but unanswered SET when it gives up as unavailable', async () => {
    jest.mocked(redisCommand).mockImplementation((async (cmd: Array<string | number>) => {
      if (cmd[0] === 'GET') throw new Error('ECONNRESET');
      const answer = await redis.command(cmd);
      if (cmd[0] === 'SET') throw new Error('ECONNRESET');
      return answer;
    }) as never);
    expect(await claimLease('k')).toEqual({ status: 'unavailable' });
    expect(redis.state.store.has('k')).toBe(false);
  });

  it('retries a claim while the Redis client is still connecting', async () => {
    redis.state.down = true;
    setTimeout(() => {
      redis.state.down = false;
    }, 50);
    expect((await claimLease('k')).status).toBe('held');
  });

  it('renews on its own while the holder works', async () => {
    jest.useFakeTimers();
    const claim = await claimLease('k');
    jest.mocked(redisCommand).mockClear();
    await jest.advanceTimersByTimeAsync(LEASE_TTL_MS);
    const evals = jest.mocked(redisCommand).mock.calls.filter(([cmd]) => cmd[0] === 'EVAL');
    expect(evals.length).toBeGreaterThanOrEqual(2);
    expect(evals[0][0]).toEqual(['EVAL', expect.stringContaining('PEXPIRE'), 1, `${REDIS_KEY_PREFIX}k`, redis.state.store.get('k'), LEASE_TTL_MS]);
    if (claim.status === 'held') await claim.lease.release();
  });
});

describe('claimLease without Redis', () => {
  beforeEach(() => {
    jest.mocked(isRedisEnabled).mockReturnValue(false);
  });

  it('holds the lease in memory and releases only its own', async () => {
    const first = await claimLease('m');
    expect(await claimLease('m')).toEqual({ status: 'busy' });
    if (first.status !== 'held') throw new Error('expected a lease');
    await first.lease.release();
    const second = await claimLease('m');
    // A second release from the first holder must not free the second holder's lease.
    await first.lease.release();
    expect(await claimLease('m')).toEqual({ status: 'busy' });
    if (second.status === 'held') await second.lease.release();
    expect(redisCommand).not.toHaveBeenCalled();
  });
});
