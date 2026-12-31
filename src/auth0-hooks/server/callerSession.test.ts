import { describe, expect, it } from '@jest/globals';
import {
  assertCallerMayConfirm,
  assertCallerMaySend,
  assertCallerMayWrite,
  callerSession,
  callerWantsFreshReads,
  runAsCaller,
  type CallerSession,
} from './callerSession';
import { approval } from './callerSession.testkit';

type Opts = Parameters<typeof runAsCaller>[2];

const caller = (over: Record<string, unknown> = {}) => ({ personId: 1, personIds: [1], ...over }) as unknown as CallerSession;
const inLane = <T>(opts: Opts, work: () => T) => runAsCaller(caller(), async () => work(), opts);
const approving = (...recipients: number[]): Opts => ({ writes: true, change: approval(...recipients) });
const write = () => assertCallerMayWrite({ method: 'PUT', path: '/Things/1' });
const send = (...ids: (number | string)[]) => assertCallerMaySend(ids.map((id) => ({ id: String(id) })));

const WRITE_REFUSED = 'Rock writes are not available on this path.';
const NOT_SENT = /nothing was sent/;

describe('assertCallerMayWrite', () => {
  it('passes the website, which has no caller', () => {
    expect(write).not.toThrow();
  });

  it('refuses the read lane and passes the write lane', async () => {
    await expect(runAsCaller(caller(), async () => write())).rejects.toThrow(WRITE_REFUSED);
    await expect(inLane({ writes: false }, write)).rejects.toThrow(WRITE_REFUSED);
    await expect(inLane({ writes: true }, write)).resolves.toBeUndefined();
  });

  it('takes the lane and the approved change from the options only, never from the session', async () => {
    const stray = caller({ writes: true, change: approval(2), approvedChange: approval(2) });

    await expect(runAsCaller(stray, async () => write())).rejects.toThrow(WRITE_REFUSED);
    await expect(runAsCaller(stray, async () => send(2))).rejects.toThrow(NOT_SENT);
    await expect(runAsCaller(stray, async () => send(2), { writes: true })).rejects.toThrow(NOT_SENT);
  });

  it('cannot be opened from inside a read lane', async () => {
    const open = () => inLane({ writes: true }, write);

    await expect(runAsCaller(caller(), open)).rejects.toThrow(WRITE_REFUSED);
    await expect(runAsCaller(caller(), () => runAsCaller(caller(), open, { writes: true }))).rejects.toThrow(WRITE_REFUSED);
  });

  it('only reads in a run started inside a write lane without asking to write', async () => {
    await expect(inLane({ writes: true }, () => runAsCaller(caller(), async () => write()))).rejects.toThrow(WRITE_REFUSED);
  });
});

describe('assertCallerMaySend', () => {
  it('passes the website, whoever it sends to', () => {
    expect(() => send(2, 3)).not.toThrow();
    expect(() => send()).not.toThrow();
  });

  it('passes exactly the approved people, in any order and however often', async () => {
    await expect(inLane(approving(2, 3, 3), () => send(3, 2, 2))).resolves.toBeUndefined();
  });

  it.each<[string, Opts, number[]]>([
    ['no approved change', { writes: true }, [2]],
    ['no approved change and nobody to send to', { writes: true }, []],
    ['an empty approved list', approving(), [2]],
    ['an empty approved list and nobody to send to', approving(), []],
    ['one person more', approving(2), [2, 3]],
    ['one person fewer', approving(2, 3), [2]],
    ['another person', approving(2), [3]],
    ['nobody to send to', approving(2), []],
  ])('refuses %s', async (_case, lane, recipients) => {
    await expect(inLane(lane, () => send(...recipients))).rejects.toThrow(NOT_SENT);
  });

  it.each<[string, Opts]>([
    ['replace', approving(2)],
    ['add to', { writes: true }],
  ])('keeps the outer approved change, which a run inside cannot %s', async (_case, outer) => {
    const inside = (ask: number) => inLane(outer, () => inLane(approving(3), () => send(ask)));

    await expect(inside(3)).rejects.toThrow(NOT_SENT);
  });

  it('still has the outer approved change in a run inside', async () => {
    await expect(inLane(approving(2), () => inLane({ writes: true }, () => send(2)))).resolves.toBeUndefined();
  });

  it('keeps two callers at the same time apart', async () => {
    const sendsAfterAWait = (approved: number, asked: number) =>
      runAsCaller(
        caller({ personId: approved }),
        async () => {
          await new Promise((resolve) => setImmediate(resolve));
          send(asked);
          return callerSession()?.personId;
        },
        approving(approved),
      );
    const [first, second, crossed] = await Promise.allSettled([
      sendsAfterAWait(2, 2),
      sendsAfterAWait(3, 3),
      sendsAfterAWait(4, 2),
    ]);
    expect(first).toEqual({ status: 'fulfilled', value: 2 });
    expect(second).toEqual({ status: 'fulfilled', value: 3 });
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

describe('callerWantsFreshReads', () => {
  it('is off for the website and by default for callers, and ignores the session object', async () => {
    expect(callerWantsFreshReads()).toBe(false);
    await expect(runAsCaller(caller({ fresh: true }), async () => callerWantsFreshReads())).resolves.toBe(false);
    await expect(inLane({ fresh: true }, () => callerWantsFreshReads())).resolves.toBe(true);
    await expect(inLane({ fresh: false }, () => callerWantsFreshReads())).resolves.toBe(false);
  });

  it('stays on inside a nested run that does not ask for fresh reads', async () => {
    await expect(inLane({ fresh: true }, () => inLane({}, () => callerWantsFreshReads()))).resolves.toBe(true);
    await expect(inLane({ fresh: true }, () => inLane({ fresh: false }, () => callerWantsFreshReads()))).resolves.toBe(true);
  });

  it('can be turned on for a nested run without turning it on for the outer run', async () => {
    const result = await inLane({}, async () => ({
      inner: await inLane({ fresh: true }, () => callerWantsFreshReads()),
      outer: callerWantsFreshReads(),
    }));
    expect(result).toEqual({ inner: true, outer: false });
  });

  it('keeps concurrent callers isolated', async () => {
    const read = (fresh: boolean) =>
      runAsCaller(
        caller({ personId: fresh ? 10 : 20 }),
        async () => {
          await new Promise((resolve) => setImmediate(resolve));
          return callerWantsFreshReads();
        },
        { fresh },
      );
    expect(await Promise.all([read(true), read(false), read(true), read(false)])).toEqual([true, false, true, false]);
  });
});
