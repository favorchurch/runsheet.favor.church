import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { isRedisEnabled, redisCommand } from '@/server-actions/internal/redisClient';
import { acquireFieldLock } from './index';

jest.mock('@/server-actions/internal/redisClient', () => ({ isRedisEnabled: jest.fn(), redisCommand: jest.fn() }));

afterEach(() => { jest.restoreAllMocks(); });

describe('field lock ownership', () => {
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
