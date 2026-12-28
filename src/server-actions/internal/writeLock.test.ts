import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { claimLease, type Lease, type LeaseClaim } from '@/server-actions/v3/services/createLease';
import {
  WRITE_LOCK_BUSY_MESSAGE,
  WRITE_LOCK_UNAVAILABLE_MESSAGE,
  WRITE_LOCK_WAIT_MS,
  WriteLockBusyError,
  rosterLockKey,
  withWriteLock,
} from './writeLock';

jest.mock('server-only', () => ({}));
jest.mock('@/server-actions/v3/services/createLease', () => ({ claimLease: jest.fn() }));

const mockClaim = jest.mocked(claimLease);
const caller: CallerSession = { personId: 1, personIds: [1] } as CallerSession;

function makeLease(events: string[], key: string, releaseImpl?: () => Promise<void>): Lease {
  return {
    renew: jest.fn(async () => 'ok' as const),
    release: jest.fn(async () => {
      events.push(`release:${key}`);
      if (releaseImpl) await releaseImpl();
    }),
  };
}

describe('withWriteLock', () => {
  beforeEach(() => {
    mockClaim.mockReset();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('formats roster lock keys consistently', () => {
    expect(rosterLockKey(5001, '2026-12-06')).toBe('roster:5001:2026-12-06');
  });

  it('uses the expected busy message text', () => {
    expect(WRITE_LOCK_BUSY_MESSAGE).toBe('Someone else is changing this. Try again.');
  });

  it('takes duplicate keys once each in sorted order and releases them after work', async () => {
    const events: string[] = [];
    mockClaim.mockImplementation(async (key) => {
      events.push(`claim:${key}`);
      return { status: 'held', lease: makeLease(events, key) };
    });

    const result = await withWriteLock(['b', 'a', 'b'], async () => {
      events.push('work');
      return 'done';
    });

    expect(result).toBe('done');
    expect(events).toEqual(['claim:a', 'claim:b', 'work', 'release:b', 'release:a']);
  });

  it('releases acquired keys when work throws and preserves the original error', async () => {
    const events: string[] = [];
    mockClaim.mockImplementation(async (key) => {
      events.push(`claim:${key}`);
      return { status: 'held', lease: makeLease(events, key) };
    });

    await expect(
      withWriteLock(['a', 'b'], async () => {
        events.push('work');
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect(events).toEqual(['claim:a', 'claim:b', 'work', 'release:b', 'release:a']);
  });

  it('passes straight through for keys already held by the same call and releases only at the owner', async () => {
    const events: string[] = [];
    mockClaim.mockImplementation(async (key) => {
      events.push(`claim:${key}`);
      return { status: 'held', lease: makeLease(events, key) };
    });

    await withWriteLock('a', async () => {
      await withWriteLock('a', async () => {
        events.push('same');
      });
      await withWriteLock(['a', 'b'], async () => {
        events.push('inner');
      });
      expect(events).toEqual(['claim:a', 'same', 'claim:b', 'inner', 'release:b']);
    });

    expect(events).toEqual(['claim:a', 'same', 'claim:b', 'inner', 'release:b', 'release:a']);
  });

  it('keeps outer held keys untouched when an inner call fails on another key', async () => {
    const events: string[] = [];
    mockClaim.mockImplementation(async (key): Promise<LeaseClaim> => {
      events.push(`claim:${key}`);
      if (key === 'b') return { status: 'unavailable' };
      return { status: 'held', lease: makeLease(events, key) };
    });

    await withWriteLock('a', async () => {
      await expect(
        runAsCaller(caller, () => withWriteLock(['a', 'b'], async () => 'never'), { writes: true }),
      ).rejects.toThrow(new WriteLockBusyError(WRITE_LOCK_UNAVAILABLE_MESSAGE));
      expect(events).toEqual(['claim:a', 'claim:b']);
    });

    expect(events).toEqual(['claim:a', 'claim:b', 'release:a']);
  });

  it('releases an earlier key when a later key is busy, then retries until both succeed', async () => {
    jest.useFakeTimers();
    const events: string[] = [];
    let bAttempts = 0;
    mockClaim.mockImplementation(async (key): Promise<LeaseClaim> => {
      events.push(`claim:${key}`);
      if (key === 'b' && ++bAttempts === 1) {
        events.push('busy:b');
        return { status: 'busy' };
      }
      return { status: 'held', lease: makeLease(events, key) };
    });

    const pending = withWriteLock(['b', 'a'], async () => {
      events.push('work');
      return 42;
    });
    await jest.advanceTimersByTimeAsync(200);

    await expect(pending).resolves.toBe(42);
    expect(events).toEqual([
      'claim:a',
      'claim:b',
      'busy:b',
      'release:a',
      'claim:a',
      'claim:b',
      'work',
      'release:b',
      'release:a',
    ]);
  });

  it('retries until the 5-second deadline, then throws WriteLockBusyError without running work', async () => {
    jest.useFakeTimers();
    mockClaim.mockResolvedValue({ status: 'busy' });
    const work = jest.fn(async () => 'never');

    let settled = false;
    const pending = withWriteLock('a', work).finally(() => {
      settled = true;
    });
    const assertion = expect(pending).rejects.toThrow(new WriteLockBusyError(WRITE_LOCK_BUSY_MESSAGE));

    await jest.advanceTimersByTimeAsync(WRITE_LOCK_WAIT_MS - 100);
    expect(settled).toBe(false);
    expect(mockClaim.mock.calls.length).toBeGreaterThan(1);

    await jest.advanceTimersByTimeAsync(200);
    await assertion;
    expect(work).not.toHaveBeenCalled();
  });

  it('runs without the lock when unavailable for the website and releases earlier held keys', async () => {
    const events: string[] = [];
    mockClaim.mockImplementation(async (key): Promise<LeaseClaim> => {
      events.push(`claim:${key}`);
      if (key === 'b') return { status: 'unavailable' };
      return { status: 'held', lease: makeLease(events, key) };
    });

    await expect(withWriteLock(['a', 'b'], async () => 'saved')).resolves.toBe('saved');
    expect(events).toEqual(['claim:a', 'claim:b', 'release:a']);
  });

  it('releases earlier keys when claimLease rejects unexpectedly', async () => {
    const events: string[] = [];
    mockClaim.mockImplementation(async (key): Promise<LeaseClaim> => {
      events.push(`claim:${key}`);
      if (key === 'b') throw new Error('unexpected claim failure');
      return { status: 'held', lease: makeLease(events, key) };
    });

    await expect(withWriteLock(['a', 'b'], async () => 'never')).rejects.toThrow('unexpected claim failure');
    expect(events).toEqual(['claim:a', 'claim:b', 'release:a']);
  });

  it('refuses with WriteLockBusyError and releases earlier keys when unavailable for a caller', async () => {
    const events: string[] = [];
    mockClaim.mockImplementation(async (key): Promise<LeaseClaim> => {
      events.push(`claim:${key}`);
      if (key === 'b') return { status: 'unavailable' };
      return { status: 'held', lease: makeLease(events, key) };
    });
    const work = jest.fn(async () => 'never');

    await expect(runAsCaller(caller, () => withWriteLock(['a', 'b'], work), { writes: true })).rejects.toThrow(
      new WriteLockBusyError(WRITE_LOCK_UNAVAILABLE_MESSAGE),
    );

    expect(work).not.toHaveBeenCalled();
    expect(events).toEqual(['claim:a', 'claim:b', 'release:a']);
  });

  it('never changes the return value or error when release fails and still releases remaining keys', async () => {
    const events: string[] = [];
    mockClaim.mockImplementation(async (key) => {
      events.push(`claim:${key}`);
      return {
        status: 'held',
        lease: makeLease(events, key, async () => {
          if (key === 'b') throw new Error('release failed');
        }),
      };
    });

    await expect(withWriteLock(['a', 'b'], async () => 'ok')).resolves.toBe('ok');
    expect(events).toEqual(['claim:a', 'claim:b', 'release:b', 'release:a']);
    await expect(
      withWriteLock(['a', 'b'], async () => {
        throw new Error('work failed');
      }),
    ).rejects.toThrow('work failed');
  });

  it('runs immediately when given no keys', async () => {
    await expect(withWriteLock([], async () => 'empty')).resolves.toBe('empty');
    expect(mockClaim).not.toHaveBeenCalled();
  });
});
