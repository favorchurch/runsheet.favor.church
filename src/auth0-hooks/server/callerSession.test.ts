import { describe, expect, it } from '@jest/globals';
import {
  assertCallerMayConfirm,
  assertCallerMaySend,
  assertCallerMayWrite,
  callerSession,
  runAsCaller,
  type CallerSession,
} from './callerSession';

const caller = (over: Partial<CallerSession> = {}) => ({ personId: 1, personIds: [1], ...over }) as CallerSession;
const inLane = <T>(over: Partial<CallerSession>, work: () => T) => runAsCaller(caller(over), async () => work());
const approving = (...recipients: number[]) => ({ writes: true, approvedChange: { recipients } });

const WRITE_REFUSED = 'Rock writes are not available on this path.';
const NOT_SENT = /nothing was sent/;

describe('assertCallerMayWrite', () => {
  it('passes the website, which has no caller', () => {
    expect(() => assertCallerMayWrite()).not.toThrow();
  });

  it('refuses the read lane and passes the write lane', async () => {
    await expect(inLane({}, assertCallerMayWrite)).rejects.toThrow(WRITE_REFUSED);
    await expect(inLane({ writes: false }, assertCallerMayWrite)).rejects.toThrow(WRITE_REFUSED);
    await expect(inLane({ writes: true }, assertCallerMayWrite)).resolves.toBeUndefined();
  });

  it('cannot be opened from inside a read lane', async () => {
    await expect(
      runAsCaller(caller(), () => runAsCaller(caller({ writes: true }), async () => assertCallerMayWrite())),
    ).rejects.toThrow(WRITE_REFUSED);
    await expect(
      runAsCaller(caller(), () =>
        runAsCaller(caller({ writes: true }), () => runAsCaller(caller({ writes: true }), async () => assertCallerMayWrite())),
      ),
    ).rejects.toThrow(WRITE_REFUSED);
  });
});

describe('assertCallerMaySend', () => {
  it('passes the website, whoever it sends to', () => {
    expect(() => assertCallerMaySend([2, 3])).not.toThrow();
    expect(() => assertCallerMaySend([])).not.toThrow();
  });

  it('passes exactly the approved people, in any order and however often', async () => {
    await expect(inLane(approving(2, 3, 3), () => assertCallerMaySend([3, 2, 2]))).resolves.toBeUndefined();
  });

  it.each<[string, Partial<CallerSession>, number[]]>([
    ['no approved change', { writes: true }, [2]],
    ['no approved change and nobody to send to', { writes: true }, []],
    ['an empty approved list', approving(), [2]],
    ['an empty approved list and nobody to send to', approving(), []],
    ['one person more', approving(2), [2, 3]],
    ['one person fewer', approving(2, 3), [2]],
    ['another person', approving(2), [3]],
    ['nobody to send to', approving(2), []],
  ])('refuses %s', async (_case, lane, recipients) => {
    await expect(inLane(lane, () => assertCallerMaySend(recipients))).rejects.toThrow(NOT_SENT);
  });

  it('keeps two callers at the same time apart', async () => {
    const sendsAfterAWait = (approved: number, asked: number) =>
      runAsCaller(caller(approving(approved)), async () => {
        await new Promise((resolve) => setImmediate(resolve));
        assertCallerMaySend([asked]);
        return callerSession()?.approvedChange?.recipients;
      });
    const [first, second, crossed] = await Promise.allSettled([
      sendsAfterAWait(2, 2),
      sendsAfterAWait(3, 3),
      sendsAfterAWait(4, 2),
    ]);
    expect(first).toEqual({ status: 'fulfilled', value: [2] });
    expect(second).toEqual({ status: 'fulfilled', value: [3] });
    expect(crossed.status).toBe('rejected');
  });
});

describe('assertCallerMayConfirm', () => {
  it('needs no approved list for the caller\'s own assignment, and one for anyone else\'s', async () => {
    await expect(inLane({ writes: true }, () => assertCallerMayConfirm(1))).resolves.toBeUndefined();
    await expect(inLane({ writes: true }, () => assertCallerMayConfirm(2))).rejects.toThrow(NOT_SENT);
    await expect(inLane(approving(2), () => assertCallerMayConfirm(2))).resolves.toBeUndefined();
    expect(() => assertCallerMayConfirm(2)).not.toThrow();
  });
});
