import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { LeaderWriteResult, RemoveResult } from '@/lib/v3/roster/leader/write/writeTypes';
import { clearIdempotencyForTests, IDEMPOTENCY_MAX_ENTRIES, IDEMPOTENCY_TTL_MS, runOnce } from '@/server-actions/v3/roster/leader/write/idempotency';

const success = (id: number): LeaderWriteResult<RemoveResult> => ({ ok: true, replayed: false, data: { action: 'remove', attendanceId: id } });
const failure: LeaderWriteResult<RemoveResult> = { ok: false, kind: 'write-failed', error: 'no' };

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-04T00:00:00Z'), doNotFake: ['nextTick', 'queueMicrotask', 'setTimeout', 'setImmediate'] });
  clearIdempotencyForTests();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('runOnce', () => {
  it('runs once per leader, action and request id, and replays the first success', async () => {
    const run = jest.fn(async () => success(1));
    const first = await runOnce(1, 'remove', 'request-0001', 'f', run);
    const second = await runOnce(1, 'remove', 'request-0001', 'f', run);
    expect(run).toHaveBeenCalledTimes(1);
    expect(first).toMatchObject({ ok: true, replayed: false });
    expect(second).toMatchObject({ ok: true, replayed: true });
  });

  it('keeps leaders and actions apart', async () => {
    const run = jest.fn(async () => success(1));
    await runOnce(1, 'remove', 'request-0001', 'f', run);
    await runOnce(2, 'remove', 'request-0001', 'f', run);
    await runOnce(1, 'assign', 'request-0001', 'f', run);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('refuses a reused id with a different fingerprint, without running', async () => {
    const run = jest.fn(async () => success(1));
    await runOnce(1, 'remove', 'request-0001', 'one', run);
    expect(await runOnce(1, 'remove', 'request-0001', 'two', run)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not keep a failure, or a run that threw', async () => {
    const run = jest.fn<() => Promise<LeaderWriteResult<RemoveResult>>>().mockResolvedValueOnce(failure).mockRejectedValueOnce(new Error('boom')).mockResolvedValue(success(2));
    expect(await runOnce(1, 'remove', 'request-0001', 'f', run)).toMatchObject({ ok: false });
    await expect(runOnce(1, 'remove', 'request-0001', 'f', run)).rejects.toThrow('boom');
    expect(await runOnce(1, 'remove', 'request-0001', 'f', run)).toMatchObject({ ok: true, replayed: false });
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('keeps a request whose write applied but whose confirmation was not sent, so a repeat neither writes nor sends again', async () => {
    const notSent: LeaderWriteResult<RemoveResult> = {
      ok: false,
      kind: 'confirmation-not-sent',
      reason: 'failed',
      call: 'PUT /Attendances/ScheduledPersonSendConfirmationCommunication',
      saved: { action: 'assign', attendanceId: 1, personId: 2, status: 'needs-response' },
      error: 'not sent',
    };
    const run = jest.fn(async () => notSent);
    expect(await runOnce(1, 'assign', 'request-0001', 'f', run)).toEqual(notSent);
    expect(await runOnce(1, 'assign', 'request-0001', 'f', run)).toEqual(notSent);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('forgets a success after the time to live', async () => {
    const run = jest.fn(async () => success(1));
    await runOnce(1, 'remove', 'request-0001', 'f', run);
    jest.setSystemTime(Date.now() + IDEMPOTENCY_TTL_MS - 1);
    await runOnce(1, 'remove', 'request-0001', 'f', run);
    expect(run).toHaveBeenCalledTimes(1);
    jest.setSystemTime(Date.now() + 2);
    await runOnce(1, 'remove', 'request-0001', 'f', run);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('shares an in-flight run, and shares its failure too', async () => {
    let release: (r: LeaderWriteResult<RemoveResult>) => void = () => {};
    const run = jest.fn(() => new Promise<LeaderWriteResult<RemoveResult>>((resolve) => (release = resolve)));
    const a = runOnce(1, 'remove', 'request-0001', 'f', run);
    const b = runOnce(1, 'remove', 'request-0001', 'f', run);
    release(failure);
    expect(await a).toEqual(failure);
    expect(await b).toEqual(failure);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('is bounded: the oldest request is dropped past the cap', async () => {
    const run = jest.fn(async () => success(1));
    for (let i = 0; i < IDEMPOTENCY_MAX_ENTRIES + 5; i++) await runOnce(1, 'remove', `request-${String(i).padStart(6, '0')}`, 'f', run);
    const calls = run.mock.calls.length;
    await runOnce(1, 'remove', 'request-000000', 'f', run);
    expect(run.mock.calls.length).toBe(calls + 1);
    await runOnce(1, 'remove', `request-${String(IDEMPOTENCY_MAX_ENTRIES + 4).padStart(6, '0')}`, 'f', run);
    expect(run.mock.calls.length).toBe(calls + 1);
  });
});
