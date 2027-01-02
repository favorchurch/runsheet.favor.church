import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { REDIS_KEY_PREFIX } from '@/constants/server';
import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';
import { claimLease } from '@/server-actions/v3/services/createLease';
import { acquireFieldLock } from './index';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(), redisCommand: jest.fn() }));

afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('field lock name', () => {
  it('starts with the prefix of this deployment and is the one a write lock on the same cell claims', async () => {
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    jest.mocked(redisCommand).mockReset().mockImplementation(async (cmd) => (cmd[0] === 'SET' ? 'OK' : 1) as never);
    const release = (await acquireFieldLock(97, 0, 'section-change'))!;
    await release();
    const claim = await claimLease('runsheet:v3:field:97:0:section-change');
    if (claim.status === 'held') await claim.lease.release();

    const name = `${REDIS_KEY_PREFIX}runsheet:v3:field:97:0:section-change`;
    const calls = jest.mocked(redisCommand).mock.calls.map(([cmd]) => cmd);
    expect(REDIS_KEY_PREFIX).not.toBe('');
    expect(calls.map((cmd) => (cmd[0] === 'SET' ? cmd[1] : cmd[3]))).toEqual([name, name, name, name]);
  });
});

describe('field lock ownership', () => {
  it('rejects a renewal response received after its lease deadline and a competing claim', async () => {
    jest.useFakeTimers();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    let finish!: (value: number) => void;
    const pending = new Promise<number>((resolve) => { finish = resolve; });
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') return 'OK' as never;
      if (String(cmd[1]).includes('pexpire')) return await pending as never;
      return 1 as never;
    });
    const old = (await acquireFieldLock(97, 1, 'AUDIO'))!;
    const renewal = old.renew();
    jest.setSystemTime(Date.now() + 60001);
    const next = (await acquireFieldLock(97, 1, 'AUDIO'))!;
    finish(1);
    expect(await renewal).toBe(false);
    expect(await old.renew()).toBe(false);
    await old();
    await next();
  });

  it('finishes release when Redis never answers', async () => {
    jest.useFakeTimers();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') return 'OK' as never;
      return await new Promise<never>(() => {});
    });
    const release = (await acquireFieldLock(97, 2, 'AUDIO'))!;
    let finished = false;
    void release().then(() => { finished = true; });
    await jest.advanceTimersByTimeAsync(2000);
    expect(finished).toBe(true);
  });

  it.each([false, true])('keeps the lease past its original expiry with Redis enabled: %s', async (redis) => {
    jest.useFakeTimers();
    jest.mocked(isRedisEnabled).mockReturnValue(redis);
    let holder = '';
    let expires = 0;
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') {
        if (holder && expires > Date.now()) return null;
        holder = String(cmd[2]); expires = Date.now() + 60000;
        return 'OK' as never;
      }
      if (holder === cmd[4] && expires > Date.now()) {
        if (String(cmd[1]).includes('pexpire')) expires = Date.now() + Number(cmd[5]);
        else holder = '';
        return 1 as never;
      }
      return 0 as never;
    });
    const release = await acquireFieldLock(98, 1, 'AUDIO');
    await jest.advanceTimersByTimeAsync(61000);
    const contender = acquireFieldLock(98, 1, 'AUDIO');
    await jest.advanceTimersByTimeAsync(2100);
    expect(await contender).toBeNull();
    await release!();
    const next = await acquireFieldLock(98, 1, 'AUDIO');
    expect(next).not.toBeNull();
    await next!();
  });

  it('does not release a newer in-process holder with a stale token', async () => {
    jest.mocked(isRedisEnabled).mockReturnValue(false);
    const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
    const oldRelease = await acquireFieldLock(99, 1, 'AUDIO');
    now.mockReturnValue(62000);
    const newRelease = await acquireFieldLock(99, 1, 'AUDIO');
    expect(oldRelease).not.toBeNull();
    expect(newRelease).not.toBeNull();
    await oldRelease!();
    const attempted = acquireFieldLock(99, 1, 'AUDIO');
    now.mockReturnValue(64001);
    expect(await attempted).toBeNull();
    await newRelease!();
  });

  it('does not delete a newer holder when a delayed Redis claim completes', async () => {
    jest.useFakeTimers();
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    let finish!: (value: string) => void;
    const pending = new Promise<string>((resolve) => { finish = resolve; });
    let holder = '';
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') { holder = String(cmd[2]); return await pending as never; }
      if (holder === cmd[4]) holder = '';
      return 0 as never;
    });
    const claim = acquireFieldLock(99, 3, 'AUDIO');
    await jest.advanceTimersByTimeAsync(2000);
    expect(await claim).toBeNull();
    holder = 'new-holder';
    finish('OK');
    await jest.advanceTimersByTimeAsync(0);
    expect(jest.mocked(redisCommand)).toHaveBeenCalledWith(['EVAL', expect.stringContaining("redis.call('get', KEYS[1]) == ARGV[1]"), 1, expect.any(String), expect.any(String)], { mustArrive: true });
    expect(holder).toBe('new-holder');
  });

  it('uses atomic token comparison to release a Redis lease', async () => {
    jest.mocked(isRedisEnabled).mockReturnValue(true);
    let holder = '';
    jest.mocked(redisCommand).mockImplementation(async (cmd) => {
      if (cmd[0] === 'SET') { holder = String(cmd[2]); return 'OK' as never; }
      expect(cmd[0]).toBe('EVAL');
      expect(cmd[1]).toContain("redis.call('get', KEYS[1]) == ARGV[1]");
      if (holder === cmd[4]) holder = '';
      return 0 as never;
    });
    const oldRelease = await acquireFieldLock(99, 2, 'AUDIO');
    holder = 'new-holder';
    await oldRelease!();
    expect(holder).toBe('new-holder');
  });
});
