import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';
import { callerSession } from '@/auth0-hooks/server/callerSession';
import { claimLease, type Lease } from '@/server-actions/v3/services/createLease';

export const WRITE_LOCK_WAIT_MS = 5_000;
const WRITE_LOCK_RETRY_MS = 100;

export const WRITE_LOCK_BUSY_MESSAGE = 'Someone else is changing this. Try again.';
export const WRITE_LOCK_UNAVAILABLE_MESSAGE =
  'Could not lock this change right now. Nothing was changed. Try again.';

/** Thrown when a write lock stays busy past the wait limit, or is unavailable for an assistant caller. */
export class WriteLockBusyError extends Error {
  constructor(message: string = WRITE_LOCK_BUSY_MESSAGE) {
    super(message);
    this.name = 'WriteLockBusyError';
  }
}

/** Shared lock key for one Rock roster team on one campus-local date (`YYYY-MM-DD`). */
export function rosterLockKey(groupId: number, isoDate: string): string {
  return `roster:${groupId}:${isoDate}`;
}

const heldKeys = new AsyncLocalStorage<ReadonlySet<string>>();

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function releaseAll(leases: readonly Lease[]): Promise<void> {
  for (let i = leases.length - 1; i >= 0; i--) {
    try {
      await leases[i].release();
    } catch (error) {
      console.warn('[write-lock] release failed:', error instanceof Error ? error.message : error);
    }
  }
}

/**
 * Runs `work` while holding one lease per unique key, acquired in sorted order. Keys already held by the current async
 * call pass straight through and are released only by the frame that acquired them. When a later key is busy, earlier
 * leases are released before retrying, up to `waitMs` in total. If the lease store is unavailable, a website
 * request runs without the lock while an assistant caller is refused with WriteLockBusyError. Release failures never
 * alter the return value or error of `work`.
 */
export async function withWriteLock<T>(
  keys: string | readonly string[],
  work: () => Promise<T>,
  waitMs: number = WRITE_LOCK_WAIT_MS,
): Promise<T> {
  const list = typeof keys === 'string' ? [keys] : keys;
  const held = heldKeys.getStore();
  const needed = [...new Set(list)].sort().filter((key) => !held?.has(key));
  if (needed.length === 0) return work();

  const deadline = Date.now() + waitMs;
  for (;;) {
    const acquired: Array<{ key: string; lease: Lease }> = [];
    let busy = false;

    try {
      for (const key of needed) {
        const claim = await claimLease(key);
        if (claim.status === 'held') {
          acquired.push({ key, lease: claim.lease });
          continue;
        }
        if (claim.status === 'busy') {
          busy = true;
          break;
        }
        // claim.status === 'unavailable'
        if (callerSession()) {
          throw new WriteLockBusyError(WRITE_LOCK_UNAVAILABLE_MESSAGE);
        }
      }
    } catch (error) {
      await releaseAll(acquired.map((entry) => entry.lease));
      throw error;
    }

    if (!busy) {
      const nextHeld = new Set(held);
      for (const entry of acquired) nextHeld.add(entry.key);
      try {
        return await heldKeys.run(nextHeld, work);
      } finally {
        await releaseAll(acquired.map((entry) => entry.lease));
      }
    }

    await releaseAll(acquired.map((entry) => entry.lease));
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new WriteLockBusyError(WRITE_LOCK_BUSY_MESSAGE);
    await pause(Math.min(WRITE_LOCK_RETRY_MS, remaining));
  }
}
