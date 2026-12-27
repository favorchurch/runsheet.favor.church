import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { revalidatePath } from 'next/cache';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { approval } from '@/auth0-hooks/server/callerSession.testkit';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet, rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import { WRITE_LOCK_BUSY_MESSAGE, WRITE_LOCK_UNAVAILABLE_MESSAGE, WRITE_LOCK_WAIT_MS } from '@/server-actions/internal/writeLock';
import { claimLease } from '@/server-actions/v3/services/createLease';
import { assignmentStatus } from '@/lib/v3/roster/rosterModel';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { ANA, BEN, CARA, ME, attendance, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import type { FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import {
  assignLeaderPerson,
  markLeaderAssignmentAccepted,
  moveLeaderAssignment,
  removeLeaderAssignment,
  resendLeaderConfirmation,
} from '@/server-actions/v3/roster/leader/write/leaderWriteActions';
import { clearIdempotencyForTests } from '@/server-actions/v3/roster/leader/write/idempotency';
import { getViewerTeamGrid } from '@/server-actions/v3/roster/viewer/viewerReadActions';
import { NORA, VERA, ZED, withViewers } from '@/server-actions/v3/roster/viewer/viewerWorld.testkit';
import {
  BOBBY,
  DATE_ONLY_TIMERS,
  FIXED_NOW,
  addOccurrence,
  attendancesExcept,
  clone,
  installRock,
  newRequestId,
  rowOf,
  seedBobby,
  type RockSetup,
} from '@/server-actions/v3/roster/leader/write/leaderWriteHarness.testkit';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  rockPut: jest.fn(),
  rockPost: jest.fn(),
  RockHttpError: class RockHttpError extends Error {
    constructor(public status: number, message: string) {
      super(message);
    }
  },
}));
jest.mock('@/server-actions/v3/services/createLease', () => ({ claimLease: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));

const mockSession = jest.mocked(getRockSession);
const mocks = { get: jest.mocked(rockGet), put: jest.mocked(rockPut), post: jest.mocked(rockPost) };
const mockClaimLease = jest.mocked(claimLease);
const revalidate = jest.mocked(revalidatePath);

let db: FakeDb;
let rock: ReturnType<typeof installRock>;
let errorSpy: ReturnType<typeof jest.spyOn>;

function install(setup: RockSetup = {}) {
  rock = installRock(db, mocks, setup);
}

const ADD = 'PUT /Attendances/ScheduledPersonAddPending';
const CONFIRM = 'PUT /Attendances/ScheduledPersonConfirm';
const REMOVE = 'PUT /Attendances/ScheduledPersonRemove';
const SEND = 'PUT /Attendances/ScheduledPersonSendConfirmationCommunication';
const NEW_OCCURRENCE = 'POST /AttendanceOccurrences';

beforeEach(() => {
  jest.useFakeTimers(DATE_ONLY_TIMERS);
  clearLeaderRefusedLookupsForTests();
  clearIdempotencyForTests();
  jest.clearAllMocks();
  errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = leaderWorld();
  install();
  mockSession.mockResolvedValue(leaderSession(ME));
  mockClaimLease.mockResolvedValue({
    status: 'held',
    lease: { renew: jest.fn(async () => 'ok' as const), release: jest.fn(async () => undefined) },
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const logged = (line: string) => errorSpy.mock.calls.some((call: unknown[]) => call[0] === line);

/** Puts Bobby into the 11:30 Audio Lead cell on 2026-12-06 and returns the base request. */
const audioLead = { groupId: 5001, locationId: 1001, scheduleId: 557, date: '2026-12-06' };

const assign = (extra: Record<string, unknown> = {}) =>
  assignLeaderPerson({ clientRequestId: newRequestId(), ...audioLead, personId: BOBBY, ...extra } as any);

/** The requests that went to Rock, in order, as `<METHOD> <path>`. */
function rockRequests(release?: jest.Mock) {
  return [
    ...(['get', 'put', 'post'] as const).flatMap((verb) =>
      mocks[verb].mock.calls.map((call, i) => ({ at: mocks[verb].mock.invocationCallOrder[i], line: `${verb.toUpperCase()} ${call[0]}` })),
    ),
    ...mockClaimLease.mock.calls.map((call, i) => ({ at: mockClaimLease.mock.invocationCallOrder[i], line: `LOCK ${call[0]}` })),
    ...(release ? release.mock.calls.map((_call, i) => ({ at: release.mock.invocationCallOrder[i], line: 'UNLOCK' })) : []),
  ]
    .sort((a, b) => a.at - b.at)
    .map((request) => request.line);
}

const ASSIGN_REQUESTS = [
  'GET /GroupTypeRoles',
  'GET /GroupMembers',
  'GET /Groups',
  'LOCK roster:5001:2026-12-06',
  'GET /GroupLocations',
  'GET /People',
  'GET /PersonAlias',
  'GET /AttendanceOccurrences',
  'GET /Locations',
  'GET /Schedules',
  'GET /Attendances',
  'GET /PersonScheduleExclusions',
  'GET /Attendances',
  'PUT /Attendances/ScheduledPersonAddPending',
  'GET /AttendanceOccurrences',
  'GET /Attendances',
  'PUT /Attendances/ScheduledPersonSendConfirmationCommunication',
];

const MARK_ACCEPTED_REQUESTS = [
  'GET /GroupTypeRoles',
  'GET /GroupMembers',
  'GET /Groups',
  'GET /Attendances',
  'GET /AttendanceOccurrences',
  'LOCK roster:5001:2026-12-06',
  'GET /Attendances',
  'GET /GroupLocations',
  'GET /Locations',
  'GET /Schedules',
  'GET /AttendanceOccurrences',
  'GET /PersonAlias',
  'GET /PersonAlias',
  'GET /PersonScheduleExclusions',
  'GET /Attendances',
  'PUT /Attendances/ScheduledPersonConfirm',
  'GET /Attendances',
];

const REMOVE_REQUESTS = [
  'GET /GroupTypeRoles',
  'GET /GroupMembers',
  'GET /Groups',
  'GET /Attendances',
  'GET /AttendanceOccurrences',
  'LOCK roster:5001:2026-12-06',
  'GET /Attendances',
  'GET /GroupLocations',
  'GET /Locations',
  'GET /Schedules',
  'GET /AttendanceOccurrences',
  'GET /PersonAlias',
  'PUT /Attendances/ScheduledPersonRemove',
  'GET /Attendances',
];

const MOVE_REQUESTS = [
  'GET /GroupTypeRoles',
  'GET /GroupMembers',
  'GET /Groups',
  'GET /Attendances',
  'GET /AttendanceOccurrences',
  'LOCK roster:5001:2026-12-06',
  'GET /Attendances',
  'GET /GroupLocations',
  'GET /Locations',
  'GET /Schedules',
  'GET /AttendanceOccurrences',
  'GET /PersonAlias',
  'GET /PersonAlias',
  'GET /AttendanceOccurrences',
  'GET /Attendances',
  'GET /PersonScheduleExclusions',
  'GET /Attendances',
  'PUT /Attendances/ScheduledPersonAddPending',
  'GET /AttendanceOccurrences',
  'GET /Attendances',
  'PUT /Attendances/ScheduledPersonRemove',
  'GET /Attendances',
  'PUT /Attendances/ScheduledPersonSendConfirmationCommunication',
];

const RESEND_REQUESTS = [
  'GET /GroupTypeRoles',
  'GET /GroupMembers',
  'GET /Groups',
  'GET /Attendances',
  'GET /AttendanceOccurrences',
  'LOCK roster:5001:2026-12-06',
  'GET /Attendances',
  'GET /GroupLocations',
  'GET /Locations',
  'GET /Schedules',
  'GET /AttendanceOccurrences',
  'GET /PersonAlias',
  'GET /PersonAlias',
  'GET /PersonScheduleExclusions',
  'GET /Attendances',
  'PUT /Attendances/ScheduledPersonSendConfirmationCommunication',
];

describe('the leader writes for the website, request by request', () => {
  it('assigns with exactly these requests', async () => {
    const release = jest.fn(async () => undefined);
    mockClaimLease.mockResolvedValue({ status: 'held', lease: { renew: jest.fn(async () => 'ok' as const), release } });

    await assignLeaderPerson({ clientRequestId: newRequestId(), ...audioLead, personId: BOBBY });

    expect(mockClaimLease).toHaveBeenCalledWith('roster:5001:2026-12-06');
    expect(release).toHaveBeenCalledTimes(1);
    expect(rockRequests(release)).toEqual([...ASSIGN_REQUESTS, 'UNLOCK']);
  });

  it('marks accepted with exactly these requests', async () => {
    const release = jest.fn(async () => undefined);
    mockClaimLease.mockResolvedValue({ status: 'held', lease: { renew: jest.fn(async () => 'ok' as const), release } });
    const row = seedBobby(db, 'pending');
    await markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: row.Id });
    expect(mockClaimLease).toHaveBeenCalledWith('roster:5001:2026-12-06');
    expect(release).toHaveBeenCalledTimes(1);
    expect(rockRequests(release)).toEqual([...MARK_ACCEPTED_REQUESTS, 'UNLOCK']);
    const occReads = mocks.get.mock.calls.filter(([path]) => path === '/AttendanceOccurrences');
    expect(occReads.every((call) => call[2] === true)).toBe(true);
  });

  it.each<[string, (rowId: number) => Promise<unknown>, string[]]>([
    ['assign', () => assignLeaderPerson({ clientRequestId: newRequestId(), ...audioLead, personId: BOBBY }), ASSIGN_REQUESTS],
    ['remove', (rowId) => removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId }), REMOVE_REQUESTS],
    ['move', (rowId) => moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 }), MOVE_REQUESTS],
    ['resend', (rowId) => resendLeaderConfirmation({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId }), RESEND_REQUESTS],
    ['mark-accepted', (rowId) => markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId }), MARK_ACCEPTED_REQUESTS],
  ])('%s runs with exact requests when lock is free and when Redis is unavailable on the website', async (name, run, expected) => {
    const release = jest.fn(async () => undefined);
    mockClaimLease.mockResolvedValue({ status: 'held', lease: { renew: jest.fn(async () => 'ok' as const), release } });
    const row = name === 'assign' ? { Id: 0 } : seedBobby(db, 'pending');
    const freeRes = await run(row.Id);
    expect(freeRes).toMatchObject({ ok: true });
    expect(mockClaimLease).toHaveBeenCalledWith('roster:5001:2026-12-06');
    expect(release).toHaveBeenCalledTimes(1);
    expect(rockRequests(release)).toEqual([...expected, 'UNLOCK']);

    db = leaderWorld();
    install();
    jest.clearAllMocks();
    mockSession.mockResolvedValue(leaderSession(ME));
    mockClaimLease.mockResolvedValue({ status: 'unavailable' });
    const again = name === 'assign' ? { Id: 0 } : seedBobby(db, 'pending');
    const downRes = await run(again.Id);
    expect(downRes).toMatchObject({ ok: true });
    expect(rockRequests()).toEqual(expected);
  });

  it.each<[string, (rowId: number) => Promise<unknown>]>([
    ['assign', () => assignLeaderPerson({ clientRequestId: newRequestId(), ...audioLead, personId: BOBBY })],
    ['remove', (rowId) => removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId })],
    ['move', (rowId) => moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 })],
    ['resend', (rowId) => resendLeaderConfirmation({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId })],
    ['mark-accepted', (rowId) => markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId })],
  ])('%s writes nothing when the lock stays busy', async (_name, run) => {
    jest.useFakeTimers({ ...DATE_ONLY_TIMERS, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
      const row = seedBobby(db, 'pending');
      mockClaimLease.mockResolvedValue({ status: 'busy' });

      let settled = false;
      const pending = run(row.Id).finally(() => {
        settled = true;
      });
      await jest.advanceTimersByTimeAsync(WRITE_LOCK_WAIT_MS - 100);
      expect(settled).toBe(false);
      expect(mockClaimLease.mock.calls.length).toBeGreaterThan(1);
      await jest.advanceTimersByTimeAsync(200);
      const result = await pending;

      expect(result).toEqual({ ok: false, kind: 'write-failed', error: WRITE_LOCK_BUSY_MESSAGE });
      expect(rock.writes.calls).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each<[string, (rowId: number) => Promise<unknown>]>([
    ['remove', (rowId) => removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId })],
    ['move', (rowId) => moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 })],
    ['resend', (rowId) => resendLeaderConfirmation({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId })],
    ['mark-accepted', (rowId) => markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: rowId })],
  ])('%s refuses as changed when the assignment team, date, or row changes between reads', async (_name, run) => {
    const cases: Array<[string, (rowId: number) => void, string | null]> = [
      ['team', () => { db.AttendanceOccurrences.find((o) => o.Id === 9001)!.GroupId = 5002; }, null],
      ['date', () => { db.AttendanceOccurrences.find((o) => o.Id === 9001)!.OccurrenceDate = '2026-12-13T00:00:00'; }, 'needs-response'],
      ['deleted', (rowId) => { db.Attendances = db.Attendances.filter((a) => a.Id !== rowId); }, null],
    ];
    for (const [_kind, mutate, expectedStatus] of cases) {
      db = leaderWorld();
      install();
      const row = seedBobby(db, 'pending');
      let attReads = 0;
      mocks.get.mockImplementation((async (path: string, params: any, noCache?: boolean) => {
        if (path === '/Attendances' && String(params?.$filter || '').includes(`Id eq ${row.Id}`) && ++attReads === 2) {
          mutate(row.Id);
        }
        return (rock.reads.get as any)(path, params, noCache);
      }) as any);

      const result = await run(row.Id);

      expect(result).toMatchObject({ ok: false, kind: 'stale', status: expectedStatus, error: expect.stringMatching(/already changed/) });
      expect(rock.writes.calls).toEqual([]);
    }
  });

  it('acquires the lock only once when the same clientRequestId is replayed', async () => {
    const req = { clientRequestId: newRequestId(), ...audioLead, personId: BOBBY };

    const first = await assignLeaderPerson(req);
    const second = await assignLeaderPerson(req);

    expect(first).toMatchObject({ ok: true, replayed: false });
    expect(second).toMatchObject({ ok: true, replayed: true });
    expect(mockClaimLease).toHaveBeenCalledTimes(1);
  });

  it('retries under the same clientRequestId after a busy lock failure', async () => {
    jest.useFakeTimers({ ...DATE_ONLY_TIMERS, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
      const req = { clientRequestId: newRequestId(), ...audioLead, personId: BOBBY };
      mockClaimLease.mockResolvedValue({ status: 'busy' });

      const pending = assignLeaderPerson(req);
      await jest.advanceTimersByTimeAsync(WRITE_LOCK_WAIT_MS + 100);
      expect(await pending).toEqual({ ok: false, kind: 'write-failed', error: WRITE_LOCK_BUSY_MESSAGE });

      const callsAfterBusy = mockClaimLease.mock.calls.length;
      mockClaimLease.mockResolvedValue({
        status: 'held',
        lease: { renew: jest.fn(async () => 'ok' as const), release: jest.fn(async () => undefined) },
      });
      const retry = await assignLeaderPerson(req);
      expect(retry).toMatchObject({ ok: true, replayed: false });
      expect(mockClaimLease.mock.calls.length).toBe(callsAfterBusy + 1);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('the leader writes for a connected assistant', () => {
  type Opts = Parameters<typeof runAsCaller>[2];
  const asCaller = <T>(opts: Opts, work: () => Promise<T>) =>
    runAsCaller({ personId: ME, personIds: [ME] } as CallerSession, work, opts);
  const approving = (...recipients: number[]) => ({ writes: true, change: approval(...recipients) });
  const ids = () => ({ clientRequestId: newRequestId(), groupId: 5001 });

  it('writes nothing in the read lane, even where a colleague has already made the change', async () => {
    const gone = seedBobby(db, 'removed');
    const pending = rowOf(db, 9001, BEN);

    const writes: (() => Promise<unknown>)[] = [
      () => assignLeaderPerson({ clientRequestId: newRequestId(), ...audioLead, personId: BOBBY }),
      () => removeLeaderAssignment({ ...ids(), attendanceId: gone.Id }),
      () => moveLeaderAssignment({ ...ids(), attendanceId: pending.Id, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 }),
      () => resendLeaderConfirmation({ ...ids(), attendanceId: pending.Id }),
      () => markLeaderAssignmentAccepted({ ...ids(), attendanceId: pending.Id }),
    ];

    for (const work of writes) {
      await expect(asCaller({ change: approval(BOBBY, BEN) }, work)).resolves.toEqual({
        ok: false,
        kind: 'write-failed',
        error: 'Rock writes are not available on this path.',
      });
      expect(mockClaimLease).not.toHaveBeenCalled();
      expect(rock.writes.calls).toEqual([]);
    }
  });

  it.each<[string, (rowId: number) => Promise<unknown>]>([
    ['assign', () => assign()],
    ['remove', (rowId) => removeLeaderAssignment({ ...ids(), attendanceId: rowId })],
    ['move', (rowId) => moveLeaderAssignment({ ...ids(), attendanceId: rowId, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 })],
    ['resend', (rowId) => resendLeaderConfirmation({ ...ids(), attendanceId: rowId })],
    ['mark-accepted', (rowId) => markLeaderAssignmentAccepted({ ...ids(), attendanceId: rowId })],
  ])('%s refuses an assistant and writes nothing when Redis is unavailable', async (_name, run) => {
    const row = seedBobby(db, 'pending');
    mockClaimLease.mockResolvedValue({ status: 'unavailable' });

    const result = await asCaller(approving(BOBBY), () => run(row.Id));

    expect(result).toEqual({ ok: false, kind: 'write-failed', error: WRITE_LOCK_UNAVAILABLE_MESSAGE });
    expect(rock.writes.calls).toEqual([]);
  });

  it('assigns and asks the approved person', async () => {
    const result = await asCaller(approving(BOBBY), () => assign());

    expect(result).toMatchObject({ ok: true, data: { confirmation: 'sent' } });
    expect(rock.writes.order()).toEqual([ADD, SEND]);
  });

  it.each<[string, Opts]>([
    ['no approved list', { writes: true }],
    ['another person approved', approving(ANA)],
    ['one person more approved', approving(BOBBY, ANA)],
  ])('makes no write at all when assigning with %s', async (_case, lane) => {
    const result = await asCaller(lane, () => assign());

    expect(result).toMatchObject({ ok: false, kind: 'write-failed', error: expect.stringMatching(/nothing was sent/) });
    expect(rock.writes.calls).toEqual([]);
  });

  it('opens no occurrence when assigning without approval to an empty slot', async () => {
    const result = await asCaller({ writes: true }, () => assign({ date: '2026-12-27' }));

    expect(result).toMatchObject({ ok: false, kind: 'write-failed', error: expect.stringMatching(/nothing was sent/) });
    expect(rock.writes.calls).toEqual([]);
  });

  it('still reports saved and not sent when the assignment changes between write and send', async () => {
    let addedId = 0;
    mocks.get.mockImplementation((async (path: string, params: any, noCache?: boolean) => {
      if (path === '/Attendances' && addedId && params.$filter === `Id eq ${addedId}`) {
        const row = db.Attendances.find((a) => a.Id === addedId);
        if (row) row.PersonAliasId = ANA * 10;
      }
      return (rock.reads.get as any)(path, params, noCache);
    }) as any);
    mocks.put.mockImplementation((async (path: string, params: any) => {
      const answer = await (rock.writes.put as any)(path, params);
      if (path === '/Attendances/ScheduledPersonAddPending') {
        addedId = rowOf(db, 9001, BOBBY).Id;
      }
      return answer;
    }) as any);

    const result = await asCaller(approving(BOBBY), () => assign());

    expect(result).toMatchObject({ ok: false, kind: 'confirmation-not-sent', saved: { action: 'assign', personId: BOBBY } });
    expect(rock.writes.order()).toEqual([ADD]);
  });

  it.each<[string, Opts]>([
    ['no approved list', { writes: true }],
    ['another person approved', approving(ANA)],
    ['one person more approved', approving(BOBBY, ANA)],
  ])('makes no write at all when moving with %s', async (_case, lane) => {
    const row = seedBobby(db, 'pending');
    const result = await asCaller(lane, () =>
      moveLeaderAssignment({ ...ids(), attendanceId: row.Id, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 }),
    );
    expect(result).toMatchObject({ ok: false, kind: 'write-failed', error: expect.stringMatching(/nothing was sent/) });
    expect(rock.writes.calls).toEqual([]);
  });

  it('opens no occurrence when moving without approval to an empty target slot', async () => {
    const row = seedBobby(db, 'pending');
    const result = await asCaller({ writes: true }, () =>
      moveLeaderAssignment({ ...ids(), attendanceId: row.Id, date: '2026-12-06', toLocationId: 1002, toScheduleId: 559 }),
    );
    expect(result).toMatchObject({ ok: false, kind: 'write-failed', error: expect.stringMatching(/nothing was sent/) });
    expect(rock.writes.calls).toEqual([]);
  });

  it('moves and asks the approved person with approval', async () => {
    const row = seedBobby(db, 'pending');
    const move = (attendanceId: number) =>
      moveLeaderAssignment({ ...ids(), attendanceId, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 });

    await expect(asCaller(approving(BOBBY), () => move(row.Id))).resolves.toMatchObject({ ok: true });
    expect(rock.writes.order()).toEqual([ADD, REMOVE, SEND]);
  });

  describe('resend', () => {
    const resend = (attendanceId: number) => resendLeaderConfirmation({ ...ids(), attendanceId });

    it('asks the approved person, having read the assignment again without cache', async () => {
      const row = seedBobby(db, 'pending');

      await expect(asCaller(approving(BOBBY), () => resend(row.Id))).resolves.toMatchObject({ ok: true });

      const reads = mocks.get.mock.calls.filter(([path, params]) => path === '/Attendances' && (params as any).$filter === `Id eq ${row.Id}`);
      expect(reads.map((call) => call[2])).toEqual([true, true, true]);
      expect(rock.writes.order()).toEqual([SEND]);
    });

    it.each<[string, (row: any) => void]>([
      ['no longer waits for an answer', (row) => Object.assign(row, { RSVP: 1, ScheduledToAttend: true })],
      ['is another person\'s now', (row) => Object.assign(row, { PersonAliasId: ANA * 10 })],
      ['is gone', (row) => Object.assign(row, { Id: -1 })],
      ['cannot be read', () => { throw new Error('Rock is away'); }],
    ])('sends nothing when the assignment %s just before the request', async (_case, change) => {
      const row = seedBobby(db, 'pending');
      const id = row.Id;
      let reads = 0;
      mocks.get.mockImplementation((async (path: string, params: any, noCache?: boolean) => {
        if (path === '/Attendances' && params.$filter === `Id eq ${id}` && ++reads === 3) change(row);
        return (rock.reads.get as any)(path, params, noCache);
      }) as any);

      const result = await asCaller(approving(BOBBY), () => resend(id));

      expect(reads).toBe(3);
      expect(result).toMatchObject({ ok: false, kind: 'confirmation-not-sent', reason: 'failed' });
      expect(rock.writes.calls).toEqual([]);
    });
  });

  describe('mark accepted', () => {
    const accept = (attendanceId: number) => markLeaderAssignmentAccepted({ ...ids(), attendanceId });

    it('needs the person approved', async () => {
      const row = seedBobby(db, 'pending');

      for (const lane of [{ writes: true }, approving(ANA)]) {
        await expect(asCaller(lane, () => accept(row.Id))).resolves.toMatchObject({
          ok: false,
          kind: 'write-failed',
          error: expect.stringMatching(/nothing was sent/),
        });
      }
      expect(rock.writes.calls).toEqual([]);

      await expect(asCaller(approving(BOBBY), () => accept(row.Id))).resolves.toMatchObject({ ok: true });
      expect(rock.writes.order()).toEqual([CONFIRM]);
    });

    it('needs no approved list for the caller\'s own assignment', async () => {
      const mine = attendance(9001, ME, 'pending');
      db.Attendances.push(mine);

      await expect(asCaller({ writes: true }, () => accept(mine.Id))).resolves.toMatchObject({ ok: true });
      expect(rock.writes.order()).toEqual([CONFIRM]);
    });
  });
});

describe('assignLeaderPerson', () => {
  it('asks the person through Rock\'s pending path, appends to an occupied cell, and reports pending', async () => {
    const before = attendancesExcept(db, []);
    const result = await assign();
    expect(result).toMatchObject({ ok: true, replayed: false, data: { action: 'assign', personId: BOBBY, status: 'needs-response' } });
    expect(rock.writes.order()).toEqual([ADD, SEND]);
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonAddPending')[0].params).toEqual({ personId: BOBBY, attendanceOccurrenceId: 9001 });
    expect(rock.writes.calls.some((c) => /Confirmed/.test(c.path))).toBe(false);

    const added = rowOf(db, 9001, BOBBY);
    // Rock's own send call asks the person, once, for the row just added.
    expect(rock.writes.calls[1].params).toEqual({ attendanceId: added.Id });
    expect((result as any).data.confirmation).toBe('sent');
    expect(added).toMatchObject({ RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false });
    expect((result as any).data.attendanceId).toBe(added.Id);
    // Ana, Ben and Cara are still in the cell, exactly as they were.
    expect(attendancesExcept(db, [added.Id])).toEqual(before);
    // A save re-renders no page: the client updates the cells it changed.
    expect(revalidate).not.toHaveBeenCalled();
  });

  it('opens the Group Scheduler slot when the service has none that day, then asks', async () => {
    const result = await assign({ scheduleId: 559 });
    expect(result).toMatchObject({ ok: true, data: { status: 'needs-response' } });
    expect(rock.writes.order()).toEqual([NEW_OCCURRENCE, ADD, SEND]);
    const created = rock.writes.callsTo('POST', '/AttendanceOccurrences')[0].params;
    expect(created).toEqual({ GroupId: 5001, LocationId: 1001, ScheduleId: 559, OccurrenceDate: '2026-12-06T00:00:00' });
    const occurrenceId = db.AttendanceOccurrences.find((o) => o.ScheduleId === 559 && o.OccurrenceDate === '2026-12-06T00:00:00')!.Id;
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonAddPending')[0].params.attendanceOccurrenceId).toBe(occurrenceId);
  });

  it('asks a person who declined again on the same row, without adding another', async () => {
    const declined = rowOf(db, 9001, CARA);
    expect(assignmentStatus(declined)).toBe('declined');
    const count = db.Attendances.length;
    const result = await assign({ personId: CARA });
    expect(result).toMatchObject({ ok: true, data: { attendanceId: declined.Id, status: 'needs-response' } });
    expect(db.Attendances).toHaveLength(count);
  });

  it('refuses a person already in the cell as a duplicate, writing nothing', async () => {
    const accepted = rowOf(db, 9001, ANA);
    expect(await assign({ personId: ANA })).toMatchObject({ ok: false, kind: 'duplicate', attendanceId: accepted.Id, status: 'confirmed' });
    const pending = rowOf(db, 9001, BEN);
    expect(await assign({ personId: BEN, overrideConflicts: true })).toMatchObject({ ok: false, kind: 'duplicate', attendanceId: pending.Id, status: 'needs-response' });
    expect(rock.writes.calls).toEqual([]);
  });

  it('refuses a blackout, and an override does not move it', async () => {
    const result = await assign({ personId: BEN, scheduleId: 557, locationId: 1002 });
    expect(result).toMatchObject({ ok: false, kind: 'blackout', reason: 'Out of town' });
    expect(await assign({ personId: BEN, locationId: 1002, overrideConflicts: true })).toMatchObject({ ok: false, kind: 'blackout' });
    expect(rock.writes.calls).toEqual([]);
  });

  it('applies a blackout limited to another team only to that team', async () => {
    // Cara's blackout covers the BNE team alone, so MNL Audio may ask her.
    expect(await assign({ personId: CARA, locationId: 1002 })).toMatchObject({ ok: true });
  });

  it('refuses a same-time conflict without the override, and writes with it', async () => {
    const refused = await assign({ personId: ANA, locationId: 1002, scheduleId: 560 });
    expect(refused).toMatchObject({ ok: false, kind: 'conflict' });
    const conflicts = (refused as any).conflicts;
    expect(conflicts.map((c: any) => [c.team, c.service, c.sameService])).toEqual([
      ['MNL Audio', 'MNL Crowne 11:30AM', false],
      ['MNL Lights', 'MNL Crowne 11:30AM', false],
    ]);
    expect(rock.writes.calls).toEqual([]);

    const overridden = await assign({ personId: ANA, locationId: 1002, scheduleId: 560, overrideConflicts: true });
    expect(overridden).toMatchObject({ ok: true, data: { status: 'needs-response' } });
    expect(rock.writes.order()).toEqual([ADD, SEND]);
  });

  it('does not count an assignment on a date Rock excludes as a conflict', async () => {
    db.Attendances.push(attendance(9003, BOBBY, 'confirmed'));
    expect(await assign({ date: '2026-12-13', scheduleId: 560, locationId: 1002 })).toMatchObject({ ok: true });
  });

  it('refuses a past service, a switched-off schedule and an excluded date', async () => {
    expect(await assign({ date: '2026-11-29' })).toMatchObject({ ok: false, kind: 'past' });
    expect(await assign({ scheduleId: 558 })).toMatchObject({ ok: false, kind: 'not-running' });
    expect(await assign({ date: '2026-12-13' })).toMatchObject({ ok: false, kind: 'not-running' });
    expect(await assign({ date: '2026-12-20', scheduleId: 559 })).toMatchObject({ ok: false, kind: 'not-running' });
    expect(rock.writes.calls).toEqual([]);
  });

  it('lets today be written to and refuses yesterday', async () => {
    jest.setSystemTime(new Date('2026-12-06T08:00:00+08:00'));
    expect(await assign({ locationId: 1002 })).toMatchObject({ ok: true });
    jest.setSystemTime(new Date('2026-12-07T00:30:00+08:00'));
    expect(await assign({ locationId: 1002, personId: CARA })).toMatchObject({ ok: false, kind: 'past' });
  });

  it('does not find a position or service the team does not run, or a person who is not there', async () => {
    expect(await assign({ locationId: 1005 })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(await assign({ scheduleId: 600 })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(await assign({ personId: 202 })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(await assign({ personId: 203 })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(await assign({ personId: 999999 })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(rock.writes.calls).toEqual([]);
  });

  it('rejects requests it cannot read', async () => {
    const bad = [
      { date: '2026-13-40' },
      { date: 'Dec 6' },
      { personId: 0 },
      { personId: '206' },
      { clientRequestId: 'short' },
      { clientRequestId: 'has spaces in it' },
      { extra: true },
    ];
    for (const patch of bad) expect(await assign(patch)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(await assignLeaderPerson({ ...audioLead, personId: BOBBY } as any)).toMatchObject({ ok: false, kind: 'invalid' });
    expect(rock.writes.calls).toEqual([]);
  });
});

describe('the campus clock decides what is past', () => {
  const bne = { groupId: 5002, locationId: 1003, scheduleId: 600, date: '2026-12-06', personId: BOBBY };

  it('a Brisbane service is still open late on its day, though Manila is a couple of hours behind', async () => {
    jest.setSystemTime(new Date('2026-12-06T12:00:00Z')); // 22:00 Sunday in Brisbane
    expect(await assignLeaderPerson({ clientRequestId: newRequestId(), ...bne })).toMatchObject({ ok: true });
  });

  it('and is past once Brisbane passes midnight, while it is still Sunday in Manila', async () => {
    jest.setSystemTime(new Date('2026-12-06T14:30:00Z')); // 00:30 Monday in Brisbane, 22:30 Sunday in Manila
    expect(await assignLeaderPerson({ clientRequestId: newRequestId(), ...bne })).toMatchObject({ ok: false, kind: 'past' });
    expect(rock.writes.calls).toEqual([]);
  });
});

describe('scope: leadership is re-resolved for the team on every mutation', () => {
  it('does not find a team the person only belongs to, or one that does not exist, and reads nothing about either', async () => {
    const lights = await assign({ groupId: 5003, locationId: 1005 });
    const nothing = await assign({ groupId: 777777 });
    expect(lights).toMatchObject({ ok: false, kind: 'not-found' });
    expect(lights).toEqual(nothing);
    expect(rock.writes.calls).toEqual([]);
    expect(new Set(rock.reads.calls.map((c) => c.path))).toEqual(new Set(['/GroupTypeRoles', '/GroupMembers', '/Groups']));
  });

  it('refuses a person who leads nothing, whatever runsheet access they hold, on all five actions', async () => {
    mockSession.mockResolvedValue(
      leaderSession(300, { rolesMap: { editor: ['2', '46'] }, access: { runsheetCampuses: ['ALL'], runsheetEditCampuses: ['ALL'], teamRunsheetCampuses: ['ALL'] } }),
    );
    const row = rowOf(db, 9001, ANA);
    const results = await Promise.all([
      assign(),
      removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: row.Id }),
      moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: row.Id, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 }),
      resendLeaderConfirmation({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: row.Id }),
      markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: row.Id }),
    ]);
    for (const result of results) expect(result).toMatchObject({ ok: false, kind: 'not-found' });
    expect(rock.writes.calls).toEqual([]);
    expect(new Set(rock.reads.calls.map((c) => c.path))).toEqual(new Set(['/GroupMembers', '/GroupTypeRoles']));
  });

  it('stops writing the moment leadership ends in Rock', async () => {
    expect(await assign()).toMatchObject({ ok: true });
    db.GroupMembers = db.GroupMembers.filter((m) => !(m.GroupId === 5001 && m.PersonId === ME));
    expect(await assign({ personId: CARA, locationId: 1002 })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonAddPending')).toHaveLength(1);
  });

  it('reaches only attendances of the led team: another team\'s entry is not found', async () => {
    const lights = rowOf(db, 9008, ANA);
    const before = clone(db.Attendances);
    const results = await Promise.all([
      removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: lights.Id }),
      resendLeaderConfirmation({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: lights.Id }),
      markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: lights.Id }),
      moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: lights.Id, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 }),
      removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: 424242 }),
    ]);
    for (const result of results) expect(result).toMatchObject({ ok: false, kind: 'not-found' });
    expect(rock.writes.calls).toEqual([]);
    expect(db.Attendances).toEqual(before);
  });

  it('signed-out and unlinked sessions are refused before any read of a team', async () => {
    mockSession.mockRejectedValue(new Error('FORBIDDEN'));
    expect(await assign()).toMatchObject({ ok: false, kind: 'signed-out' });
    mockSession.mockResolvedValue({ contact: {} } as any);
    expect(await assign()).toMatchObject({ ok: false, kind: 'no-person' });
    expect(rock.reads.calls).toEqual([]);
  });
});

describe('removeLeaderAssignment', () => {
  const remove = (attendanceId: number, extra: Record<string, unknown> = {}) =>
    removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId, ...extra } as any);

  it('removes only the targeted attendance: the others in the cell and the other service times stay', async () => {
    const ana = rowOf(db, 9001, ANA);
    const before = attendancesExcept(db, [ana.Id]);
    const result = await remove(ana.Id);
    expect(result).toMatchObject({ ok: true, replayed: false, data: { action: 'remove', attendanceId: ana.Id } });
    expect(rock.writes.order()).toEqual([REMOVE]);
    expect(rock.writes.calls[0].params).toEqual({ attendanceId: ana.Id });
    expect(assignmentStatus(rowOf(db, 9001, ANA))).toBeNull();
    expect(attendancesExcept(db, [ana.Id])).toEqual(before);
    // A save re-renders no page: the client updates the cells it changed.
    expect(revalidate).not.toHaveBeenCalled();
  });

  it('removes a declined entry, which stays until a leader removes it', async () => {
    const cara = rowOf(db, 9001, CARA);
    expect(await remove(cara.Id)).toMatchObject({ ok: true });
    expect(assignmentStatus(rowOf(db, 9001, CARA))).toBeNull();
  });

  it('reports an entry that is already removed as stale', async () => {
    const gone = rowOf(db, 9002, CARA);
    expect(assignmentStatus(gone)).toBeNull();
    expect(await remove(gone.Id)).toMatchObject({ ok: false, kind: 'stale', status: null });
    expect(rock.writes.calls).toEqual([]);
  });

  it('reports an entry that changed since it was shown', async () => {
    const ana = rowOf(db, 9001, ANA);
    expect(await remove(ana.Id)).toMatchObject({ ok: true });
    expect(await remove(ana.Id)).toMatchObject({ ok: false, kind: 'stale', status: null });
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonRemove')).toHaveLength(1);
  });

  it('refuses past services and #246 excluded dates', async () => {
    addOccurrence(db, 9301, 5001, 1001, 557, '2026-11-29');
    db.Attendances.push(attendance(9301, ANA, 'confirmed'));
    const past = rowOf(db, 9301, ANA);
    const excluded = rowOf(db, 9003, ANA);
    const switchedOff = rowOf(db, 9006, BEN);
    expect(await remove(past.Id)).toMatchObject({ ok: false, kind: 'past' });
    expect(await remove(excluded.Id)).toMatchObject({ ok: false, kind: 'not-running' });
    expect(await remove(switchedOff.Id)).toMatchObject({ ok: false, kind: 'not-running' });
    expect(rock.writes.calls).toEqual([]);
  });

  it('does not let a blackout stop a removal', async () => {
    const ben = rowOf(db, 9001, BEN);
    expect(await remove(ben.Id)).toMatchObject({ ok: true });
  });
});

describe('markLeaderAssignmentAccepted', () => {
  const accept = (attendanceId: number, extra: Record<string, unknown> = {}) =>
    markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId, ...extra } as any);

  it('accepts a pending entry through the same Rock call the person\'s own Accept uses', async () => {
    const row = seedBobby(db, 'pending');
    const before = attendancesExcept(db, [row.Id]);
    const result = await accept(row.Id);
    expect(result).toMatchObject({ ok: true, data: { action: 'mark-accepted', attendanceId: row.Id, status: 'confirmed', noop: false } });
    expect(rock.writes.order()).toEqual([CONFIRM]);
    expect(rock.writes.calls[0].params).toEqual({ attendanceId: row.Id });
    expect(assignmentStatus(db.Attendances.find((a) => a.Id === row.Id)!)).toBe('confirmed');
    expect(attendancesExcept(db, [row.Id])).toEqual(before);
  });

  it('is a no-op success on an entry that is already accepted', async () => {
    const ana = rowOf(db, 9001, ANA);
    expect(await accept(ana.Id)).toMatchObject({ ok: true, data: { status: 'confirmed', noop: true } });
    expect(rock.writes.calls).toEqual([]);
  });

  it('is stale on a declined or removed entry', async () => {
    expect(await accept(rowOf(db, 9001, CARA).Id)).toMatchObject({ ok: false, kind: 'stale', status: 'declined' });
    expect(await accept(rowOf(db, 9002, CARA).Id)).toMatchObject({ ok: false, kind: 'stale', status: null });
    expect(rock.writes.calls).toEqual([]);
  });

  it('rechecks the blackout and the conflicts first', async () => {
    // Ben has a pending request, then a blackout covering the service.
    const ben = db.Attendances.find((a) => a.OccurrenceId === 9001 && a.PersonAliasId === BEN * 10 && assignmentStatus(a) === 'needs-response')!;
    expect(await accept(ben.Id, { overrideConflicts: true })).toMatchObject({ ok: false, kind: 'blackout', reason: 'Out of town' });

    const row = seedBobby(db, 'pending');
    db.Attendances.push(attendance(9008, BOBBY, 'confirmed'));
    expect(await accept(row.Id)).toMatchObject({ ok: false, kind: 'conflict' });
    expect(rock.writes.calls).toEqual([]);
    expect(await accept(row.Id, { overrideConflicts: true })).toMatchObject({ ok: true, data: { noop: false } });
  });

  it('refuses a past or excluded service', async () => {
    // 9003 is 11:30 on 2026-12-13, a date Rock excludes from that schedule.
    db.Attendances.push(attendance(9003, BOBBY, 'pending'));
    expect(await accept(rowOf(db, 9003, BOBBY).Id)).toMatchObject({ ok: false, kind: 'not-running' });
    addOccurrence(db, 9302, 5001, 1001, 557, '2026-11-29');
    db.Attendances.push(attendance(9302, BOBBY, 'pending'));
    expect(await accept(rowOf(db, 9302, BOBBY).Id)).toMatchObject({ ok: false, kind: 'past' });
    expect(rock.writes.calls).toEqual([]);
  });
});

describe('resendLeaderConfirmation', () => {
  const resend = (attendanceId: number, extra: Record<string, unknown> = {}) =>
    resendLeaderConfirmation({ clientRequestId: newRequestId(), groupId: 5001, attendanceId, ...extra } as any);

  it('asks a pending person again through Rock\'s send call on their own row, without re-adding them', async () => {
    const row = seedBobby(db, 'pending');
    const count = db.Attendances.length;
    const before = attendancesExcept(db, [row.Id]);
    const result = await resend(row.Id);
    expect(result).toMatchObject({ ok: true, data: { action: 'resend', attendanceId: row.Id, status: 'needs-response', confirmation: 'sent' } });
    expect(rock.writes.order()).toEqual([SEND]);
    expect(rock.writes.calls[0].params).toEqual({ attendanceId: row.Id });
    expect(db.Attendances).toHaveLength(count);
    expect(attendancesExcept(db, [row.Id])).toEqual(before);
  });

  it('is stale on an accepted, declined or removed entry, and writes nothing', async () => {
    expect(await resend(rowOf(db, 9001, ANA).Id)).toMatchObject({ ok: false, kind: 'stale', status: 'confirmed' });
    expect(await resend(rowOf(db, 9001, CARA).Id)).toMatchObject({ ok: false, kind: 'stale', status: 'declined' });
    expect(await resend(rowOf(db, 9002, CARA).Id)).toMatchObject({ ok: false, kind: 'stale', status: null });
    expect(rock.writes.calls).toEqual([]);
  });

  it('rechecks availability: a blackout refuses', async () => {
    const ben = db.Attendances.find((a) => a.OccurrenceId === 9001 && a.PersonAliasId === BEN * 10 && assignmentStatus(a) === 'needs-response')!;
    expect(await resend(ben.Id)).toMatchObject({ ok: false, kind: 'blackout' });
    expect(rock.writes.calls).toEqual([]);
  });
});

describe('moveLeaderAssignment', () => {
  const move = (attendanceId: number, to: { toLocationId: number; toScheduleId: number }, extra: Record<string, unknown> = {}) =>
    moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId, date: '2026-12-06', ...to, ...extra } as any);
  const toFoh = { toLocationId: 1002, toScheduleId: 557 };

  it('adds the new assignment first, then removes the original, and touches nothing else', async () => {
    const source = seedBobby(db, 'confirmed');
    // Bobby also serves at 3PM here and at 9AM in Brisbane: those must not change.
    addOccurrence(db, 9101, 5001, 1001, 559, '2026-12-06');
    const threePm = attendance(9101, BOBBY, 'confirmed');
    const bne = attendance(9009, BOBBY, 'pending');
    db.Attendances.push(threePm, bne);
    const before = attendancesExcept(db, [source.Id]);

    const result = await move(source.Id, toFoh);
    const added = rowOf(db, 9002, BOBBY);
    expect(result).toMatchObject({ ok: true, replayed: false, data: { action: 'move', fromAttendanceId: source.Id, attendanceId: added.Id, status: 'needs-response' } });
    // Add before remove, then the new assignment (not the original) is sent for confirmation.
    expect(rock.writes.order()).toEqual([ADD, REMOVE, SEND]);
    expect(rock.writes.calls[0].params).toEqual({ personId: BOBBY, attendanceOccurrenceId: 9002 });
    expect(rock.writes.calls[1].params).toEqual({ attendanceId: source.Id });
    expect(rock.writes.calls[2].params).toEqual({ attendanceId: added.Id });
    expect((result as any).data.confirmation).toBe('sent');
    expect(assignmentStatus(added)).toBe('needs-response');
    expect(assignmentStatus(db.Attendances.find((a) => a.Id === source.Id)!)).toBeNull();
    // Everyone else in both cells, the 3PM row and the Brisbane row are as they were.
    expect(attendancesExcept(db, [source.Id, added.Id])).toEqual(before.filter((a) => a.Id !== added.Id));
    expect(db.Attendances.find((a) => a.Id === threePm.Id)).toMatchObject({ RSVP: 1 });
    expect(db.Attendances.find((a) => a.Id === bne.Id)).toMatchObject({ RSVP: 3, RequestedToAttend: true });
  });

  it('moves to another service on the same day, opening its slot first', async () => {
    const source = seedBobby(db, 'pending');
    const result = await move(source.Id, { toLocationId: 1002, toScheduleId: 559 });
    expect(result).toMatchObject({ ok: true });
    expect(rock.writes.order()).toEqual([NEW_OCCURRENCE, ADD, REMOVE, SEND]);
  });

  it('refuses another day, whole', async () => {
    const source = seedBobby(db, 'confirmed');
    const before = clone(db.Attendances);
    const result = await moveLeaderAssignment({
      clientRequestId: newRequestId(), groupId: 5001, attendanceId: source.Id, date: '2026-12-13', toLocationId: 1002, toScheduleId: 557,
    });
    expect(result).toMatchObject({ ok: false, kind: 'invalid' });
    expect(rock.writes.calls).toEqual([]);
    expect(db.Attendances).toEqual(before);
  });

  it('refuses a move to the same cell, to a person already there, and from a declined or removed entry', async () => {
    const source = seedBobby(db, 'confirmed');
    expect(await move(source.Id, { toLocationId: 1001, toScheduleId: 557 })).toMatchObject({ ok: false, kind: 'invalid' });

    db.Attendances.push(attendance(9002, BOBBY, 'pending'));
    expect(await move(source.Id, toFoh)).toMatchObject({ ok: false, kind: 'duplicate', status: 'needs-response' });

    expect(await move(rowOf(db, 9001, CARA).Id, toFoh)).toMatchObject({ ok: false, kind: 'stale', status: 'declined' });
    expect(await move(rowOf(db, 9002, CARA).Id, { toLocationId: 1001, toScheduleId: 557 })).toMatchObject({ ok: false, kind: 'stale', status: null });
    expect(rock.writes.calls).toEqual([]);
  });

  it('refuses a position or service the team does not run, past dates and excluded dates', async () => {
    const source = seedBobby(db, 'confirmed');
    expect(await move(source.Id, { toLocationId: 1005, toScheduleId: 557 })).toMatchObject({ ok: false, kind: 'not-found' });
    expect(await move(source.Id, { toLocationId: 1001, toScheduleId: 558 })).toMatchObject({ ok: false, kind: 'not-running' });
    jest.setSystemTime(new Date('2026-12-07T09:00:00+08:00'));
    expect(await move(source.Id, toFoh)).toMatchObject({ ok: false, kind: 'past' });
    expect(rock.writes.calls).toEqual([]);
  });

  it('checks the target for a blackout and conflicts, and does not count the entry being moved', async () => {
    const source = seedBobby(db, 'confirmed');
    // Same service, other position: only Bobby's own original overlaps, and it is going away.
    expect(await move(source.Id, toFoh)).toMatchObject({ ok: true });

    const second = attendance(9001, BOBBY, 'confirmed');
    db.Attendances.push(second);
    db.Attendances.push(attendance(9008, BOBBY, 'confirmed'));
    const conflicted = await move(second.Id, { toLocationId: 1002, toScheduleId: 560 });
    expect(conflicted).toMatchObject({ ok: false, kind: 'conflict' });
    expect(await move(second.Id, { toLocationId: 1002, toScheduleId: 560 }, { overrideConflicts: true })).toMatchObject({ ok: true });

    db.PersonScheduleExclusions.push({ Id: 77, PersonAliasId: BOBBY * 10, StartDate: '2026-12-06T00:00:00', EndDate: '2026-12-06T00:00:00', Title: 'Wedding', GroupId: null });
    const third = attendance(9001, BOBBY, 'confirmed');
    db.Attendances.push(third);
    expect(await move(third.Id, { toLocationId: 1002, toScheduleId: 559 }, { overrideConflicts: true })).toMatchObject({ ok: false, kind: 'blackout', reason: 'Wedding' });
  });
});

describe('a repeated request', () => {
  const same = { clientRequestId: 'dup-request-0001', ...audioLead, personId: BOBBY };

  it('does not double-assign or re-send: the second answer is the first, replayed', async () => {
    const first = await assignLeaderPerson(same);
    const second = await assignLeaderPerson(same);
    expect(first).toMatchObject({ ok: true, replayed: false });
    expect(second).toMatchObject({ ok: true, replayed: true });
    expect((second as any).data).toEqual((first as any).data);
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonAddPending')).toHaveLength(1);
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonSendConfirmationCommunication')).toHaveLength(1);
    expect(db.Attendances.filter((a) => a.OccurrenceId === 9001 && a.PersonAliasId === BOBBY * 10)).toHaveLength(1);
  });

  it('shares one write between requests that arrive together', async () => {
    const [a, b] = await Promise.all([assignLeaderPerson(same), assignLeaderPerson(same)]);
    expect([a, b].filter((r) => r.ok && (r as any).replayed)).toHaveLength(1);
    expect([a, b].every((r) => r.ok)).toBe(true);
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonAddPending')).toHaveLength(1);
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonSendConfirmationCommunication')).toHaveLength(1);
  });

  it('refuses the same id for a different change, writing nothing for it', async () => {
    await assignLeaderPerson(same);
    const other = await assignLeaderPerson({ ...same, locationId: 1002 });
    expect(other).toMatchObject({ ok: false, kind: 'invalid' });
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonAddPending')).toHaveLength(1);
    // The override flag is part of the change: it cannot ride on a request id that had none.
    expect(await assignLeaderPerson({ ...same, overrideConflicts: true })).toMatchObject({ ok: false, kind: 'invalid' });
  });

  it('is forgotten after ten minutes, so a late retry sees Rock as it is', async () => {
    await assignLeaderPerson(same);
    jest.setSystemTime(new Date(FIXED_NOW.getTime() + 11 * 60_000));
    expect(await assignLeaderPerson(same)).toMatchObject({ ok: false, kind: 'duplicate' });
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonAddPending')).toHaveLength(1);
  });

  it('holds for remove, resend and accept', async () => {
    const pending = seedBobby(db, 'pending');
    const accepted = rowOf(db, 9001, ANA);
    const ids = { resend: 'dup-resend-0001', accept: 'dup-accept-0001', remove: 'dup-remove-0001' };
    const calls = {
      resend: () => resendLeaderConfirmation({ clientRequestId: ids.resend, groupId: 5001, attendanceId: pending.Id }),
      accept: () => markLeaderAssignmentAccepted({ clientRequestId: ids.accept, groupId: 5001, attendanceId: pending.Id }),
      remove: () => removeLeaderAssignment({ clientRequestId: ids.remove, groupId: 5001, attendanceId: accepted.Id }),
    };
    for (const call of Object.values(calls)) {
      expect(await call()).toMatchObject({ ok: true, replayed: false });
      expect(await call()).toMatchObject({ ok: true, replayed: true });
    }
    expect(rock.writes.order()).toEqual([SEND, CONFIRM, REMOVE]);
  });

  it('holds for a move: one add, one removal, one send', async () => {
    const source = seedBobby(db, 'confirmed');
    const moveAgain = () =>
      moveLeaderAssignment({ clientRequestId: 'dup-move-00001', groupId: 5001, attendanceId: source.Id, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 });
    expect(await moveAgain()).toMatchObject({ ok: true, replayed: false });
    expect(await moveAgain()).toMatchObject({ ok: true, replayed: true });
    expect(rock.writes.order()).toEqual([ADD, REMOVE, SEND]);
  });

  it('does not remember a failure, so the retry under the same id really runs', async () => {
    install({ writes: { [ADD]: 403 } });
    expect(await assignLeaderPerson(same)).toMatchObject({ ok: false, kind: 'refused' });
    rock.writes.setFault(ADD, null);
    expect(await assignLeaderPerson(same)).toMatchObject({ ok: true, replayed: false });
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonAddPending')).toHaveLength(2);
    expect(db.Attendances.filter((a) => a.OccurrenceId === 9001 && a.PersonAliasId === BOBBY * 10)).toHaveLength(1);
  });
});

describe('Rock refusals', () => {
  const REFUSED = (call: string) => `[v3-roster-leader] refused ${call}`;

  it.each([
    ['assign', ADD, 403],
    ['assign', ADD, 401],
    ['assign (opening the slot)', NEW_OCCURRENCE, 403],
  ])('%s refused on %s (%s) names the endpoint, logs its signature and tries nothing else', async (label, key, status) => {
    install({ writes: { [key]: status } });
    const before = clone(db);
    const result = await assign(label.startsWith('assign (') ? { scheduleId: 559 } : {});
    expect(result).toMatchObject({ ok: false, kind: 'refused', call: key, status });
    expect(logged(REFUSED(key))).toBe(true);
    expect(rock.writes.order()).toEqual([key]);
    expect(mocks.put.mock.calls.length + mocks.post.mock.calls.length).toBe(1);
    expect(db).toEqual(before);
  });

  it('refuses remove, accept and resend on their own endpoints', async () => {
    install({ writes: { [REMOVE]: 403, [CONFIRM]: 401, [SEND]: 403 } });
    const pending = seedBobby(db, 'pending');
    const ana = rowOf(db, 9001, ANA);
    const before = clone(db.Attendances);
    expect(await removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: ana.Id })).toMatchObject({ ok: false, kind: 'refused', call: REMOVE, status: 403 });
    expect(await markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: pending.Id })).toMatchObject({ ok: false, kind: 'refused', call: CONFIRM, status: 401 });
    expect(await resendLeaderConfirmation({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: pending.Id })).toMatchObject({
      ok: false,
      kind: 'confirmation-not-sent',
      reason: 'refused',
      call: SEND,
      status: 403,
    });
    for (const key of [REMOVE, CONFIRM, SEND]) expect(logged(REFUSED(key))).toBe(true);
    expect(db.Attendances).toEqual(before);
  });

  it('a refused availability or scope read is a refusal too, and nothing is written', async () => {
    install({ reads: { faults: { '/PersonScheduleExclusions': 403 } } });
    expect(await assign()).toMatchObject({ ok: false, kind: 'refused', call: 'GET /PersonScheduleExclusions', status: 403 });
    expect(logged(REFUSED('GET /PersonScheduleExclusions'))).toBe(true);

    install({ reads: { faults: { '/GroupMembers': 401 } } });
    expect(await assign()).toMatchObject({ ok: false, kind: 'refused', call: 'GET /GroupMembers', status: 401 });
    expect(rock.writes.calls).toEqual([]);
  });

  it('after a refusal the retry under the same request id goes through once Rock allows it', async () => {
    install({ writes: { [ADD]: 403 } });
    const request = { clientRequestId: 'retry-request-001', ...audioLead, personId: BOBBY };
    expect(await assignLeaderPerson(request)).toMatchObject({ ok: false, kind: 'refused' });
    rock.writes.setFault(ADD, null);
    expect(await assignLeaderPerson(request)).toMatchObject({ ok: true });
  });
});

describe('a write that does not land cleanly', () => {
  it('a rejected write is a failure and changes nothing', async () => {
    install({ writes: { [ADD]: 500 } });
    const before = clone(db.Attendances);
    expect(await assign()).toMatchObject({ ok: false, kind: 'write-failed' });
    expect(db.Attendances).toEqual(before);
    expect(rock.writes.order()).toEqual([ADD]);
  });

  it('a lost response is a success when Rock read-back shows the request', async () => {
    install({ writes: { [ADD]: { status: 500, applied: true } } });
    expect(await assign()).toMatchObject({ ok: true, data: { status: 'needs-response' } });
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonAddPending')).toHaveLength(1);
  });

  it('a write that cannot be read back is unconfirmed, never a success', async () => {
    install({ reads: { faultWhen: [{ path: '/AttendanceOccurrences', status: 500, when: () => rock.writes.calls.length > 0 }] } });
    expect(await assign()).toMatchObject({ ok: false, kind: 'unconfirmed' });
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonSendConfirmationCommunication')).toEqual([]);
    const ana = rowOf(db, 9001, ANA);
    install({ reads: { faultWhen: [{ path: '/Attendances', status: 500, when: () => rock.writes.calls.length > 0 }] } });
    expect(await removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: ana.Id })).toMatchObject({ ok: false, kind: 'unconfirmed' });
  });

  it('a read-back that shows something else is not a success', async () => {
    // Rock answers the pending request, but the person's row reads back declined.
    const real = rock.writes.put;
    mocks.put.mockImplementation((async (path: string, params: any) => {
      await real(path, params);
      Object.assign(rowOf(db, 9001, BOBBY), { RSVP: 0 });
    }) as any);
    expect(await assign()).toMatchObject({ ok: false, kind: 'unconfirmed' });
  });

  it('remove and accept report a rejected write', async () => {
    install({ writes: { [REMOVE]: 500, [CONFIRM]: 500 } });
    const ana = rowOf(db, 9001, ANA);
    const pending = seedBobby(db, 'pending');
    expect(await removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: ana.Id })).toMatchObject({ ok: false, kind: 'write-failed' });
    expect(await markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: pending.Id })).toMatchObject({ ok: false, kind: 'write-failed' });
    expect(assignmentStatus(db.Attendances.find((a) => a.Id === ana.Id)!)).toBe('confirmed');
  });
});

describe('a move that is only half done', () => {
  const toFoh = { toLocationId: 1002, toScheduleId: 557 };
  const move = (attendanceId: number, to = toFoh, date = '2026-12-06') =>
    moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId, date, ...to });

  it('never removes the original when the add was rejected', async () => {
    install({ writes: { [ADD]: 500 } });
    const source = seedBobby(db, 'confirmed');
    const result = await move(source.Id);
    expect(result).toMatchObject({ ok: false, kind: 'write-failed', move: { added: false, originalRemoved: false, addedAttendanceId: null } });
    expect(rock.writes.order()).toEqual([ADD]);
    expect(assignmentStatus(db.Attendances.find((a) => a.Id === source.Id)!)).toBe('confirmed');
  });

  it('never removes the original when the add was refused, and names the add', async () => {
    install({ writes: { [ADD]: 403 } });
    const source = seedBobby(db, 'confirmed');
    const result = await move(source.Id);
    expect(result).toMatchObject({ ok: false, kind: 'refused', call: ADD, status: 403, move: { added: false, originalRemoved: false } });
    expect(logged(`[v3-roster-leader] refused ${ADD}`)).toBe(true);
    expect(rock.writes.order()).toEqual([ADD]);
  });

  it('never removes the original when the new slot cannot be opened', async () => {
    install({ writes: { [NEW_OCCURRENCE]: 403 } });
    const source = seedBobby(db, 'confirmed');
    const result = await move(source.Id, { toLocationId: 1002, toScheduleId: 559 });
    expect(result).toMatchObject({ ok: false, kind: 'refused', call: NEW_OCCURRENCE, move: { added: false, originalRemoved: false } });
    expect(rock.writes.order()).toEqual([NEW_OCCURRENCE]);
  });

  it('keeps the original when the add cannot be checked', async () => {
    install({ reads: { faultWhen: [{ path: '/AttendanceOccurrences', status: 500, when: () => rock.writes.calls.length > 0 }] } });
    const source = seedBobby(db, 'confirmed');
    const result = await move(source.Id);
    expect(result).toMatchObject({ ok: false, kind: 'unconfirmed', move: { added: null, originalRemoved: false } });
    expect(rock.writes.order()).toEqual([ADD]);
    expect(assignmentStatus(db.Attendances.find((a) => a.Id === source.Id)!)).toBe('confirmed');
  });

  it('carries on when the add landed but its response was lost', async () => {
    install({ writes: { [ADD]: { status: 500, applied: true } } });
    const source = seedBobby(db, 'confirmed');
    expect(await move(source.Id)).toMatchObject({ ok: true });
    expect(rock.writes.order()).toEqual([ADD, REMOVE, SEND]);
  });

  it('reports the add applied and the original still there when the removal was rejected, then finishes by removing it', async () => {
    install({ writes: { [REMOVE]: 500 } });
    const source = seedBobby(db, 'confirmed');
    const result = await move(source.Id);
    const added = rowOf(db, 9002, BOBBY);
    expect(result).toMatchObject({ ok: false, kind: 'partial', move: { added: true, originalRemoved: false, addedAttendanceId: added.Id } });
    expect(assignmentStatus(added)).toBe('needs-response');
    expect(assignmentStatus(db.Attendances.find((a) => a.Id === source.Id)!)).toBe('confirmed');
    // A half-done move asks the person nothing.
    expect(rock.writes.order()).toEqual([ADD, REMOVE]);

    rock.writes.setFault(REMOVE, null);
    expect(await removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: source.Id })).toMatchObject({ ok: true });
    expect(db.Attendances.filter((a) => a.PersonAliasId === BOBBY * 10 && assignmentStatus(a) !== null)).toEqual([added]);
  });

  it('reports a refused removal as a refusal that still says which half applied', async () => {
    install({ writes: { [REMOVE]: 403 } });
    const source = seedBobby(db, 'confirmed');
    const result = await move(source.Id);
    expect(result).toMatchObject({ ok: false, kind: 'refused', call: REMOVE, status: 403, move: { added: true, originalRemoved: false } });
    expect(logged(`[v3-roster-leader] refused ${REMOVE}`)).toBe(true);
    expect(rock.writes.order()).toEqual([ADD, REMOVE]);
  });

  it('counts the move done when the removal landed but its response was lost', async () => {
    install({ writes: { [REMOVE]: { status: 500, applied: true } } });
    const source = seedBobby(db, 'confirmed');
    expect(await move(source.Id)).toMatchObject({ ok: true });
  });

  it('says the removal is unknown when it cannot be read back', async () => {
    install({ reads: { faultWhen: [{ path: '/Attendances', status: 500, when: () => rock.writes.calls.length >= 2 }] } });
    const source = seedBobby(db, 'confirmed');
    const result = await move(source.Id);
    expect(result).toMatchObject({ ok: false, kind: 'partial', move: { added: true, originalRemoved: null } });
    expect(rock.writes.order()).toEqual([ADD, REMOVE]);
  });
});

describe('the confirmation request', () => {
  const sends = () => rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonSendConfirmationCommunication');
  const resend = (attendanceId: number, requestId = newRequestId()) =>
    resendLeaderConfirmation({ clientRequestId: requestId, groupId: 5001, attendanceId });
  const move = (attendanceId: number, requestId = newRequestId()) =>
    moveLeaderAssignment({ clientRequestId: requestId, groupId: 5001, attendanceId, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 });

  it.each([
    ['refused (403)', 403, 'refused', 403],
    ['refused (401)', 401, 'refused', 401],
    ['rejected', 500, 'failed', undefined],
  ])('an assign whose send is %s keeps the assignment and is not a success', async (_label, fault, reason, status) => {
    install({ writes: { [SEND]: fault } });
    const result = await assign();
    const added = rowOf(db, 9001, BOBBY);
    expect(result).toMatchObject({
      ok: false,
      kind: 'confirmation-not-sent',
      reason,
      call: SEND,
      saved: { action: 'assign', attendanceId: added.Id, personId: BOBBY, status: 'needs-response' },
    });
    expect((result as any).status).toBe(status);
    expect(assignmentStatus(added)).toBe('needs-response');
    // One send attempt, no other path tried.
    expect(rock.writes.order()).toEqual([ADD, SEND]);
    expect(logged(`[v3-roster-leader] refused ${SEND}`)).toBe(reason === 'refused');
  });

  it('answers a repeat of an assign whose send failed from the first answer: no second write, no second send', async () => {
    install({ writes: { [SEND]: 403 } });
    const request = { clientRequestId: 'dup-send-fail-01', ...audioLead, personId: BOBBY };
    const first = await assignLeaderPerson(request);
    rock.writes.setFault(SEND, null);
    const second = await assignLeaderPerson(request);
    expect(second).toEqual(first);
    expect(rock.writes.order()).toEqual([ADD, SEND]);
  });

  it('a move whose send failed has fully moved and says the confirmation was not sent', async () => {
    install({ writes: { [SEND]: 500 } });
    const source = seedBobby(db, 'confirmed');
    const result = await move(source.Id);
    const added = rowOf(db, 9002, BOBBY);
    expect(result).toMatchObject({
      ok: false,
      kind: 'confirmation-not-sent',
      reason: 'failed',
      saved: { action: 'move', fromAttendanceId: source.Id, attendanceId: added.Id },
    });
    expect(assignmentStatus(db.Attendances.find((a) => a.Id === source.Id)!)).toBeNull();
    expect(assignmentStatus(added)).toBe('needs-response');
    expect(rock.writes.order()).toEqual([ADD, REMOVE, SEND]);
  });

  it('a move whose send was refused names the send call', async () => {
    install({ writes: { [SEND]: 403 } });
    const source = seedBobby(db, 'confirmed');
    expect(await move(source.Id)).toMatchObject({ ok: false, kind: 'confirmation-not-sent', reason: 'refused', call: SEND, status: 403 });
    expect(logged(`[v3-roster-leader] refused ${SEND}`)).toBe(true);
  });

  it('a move that is refused or rejected before it is whole sends nothing', async () => {
    install({ writes: { [ADD]: 500 } });
    const source = seedBobby(db, 'confirmed');
    await move(source.Id);
    expect(sends()).toEqual([]);
  });

  it('a refused resend changes nothing and tries no other path', async () => {
    install({ writes: { [SEND]: 403 } });
    const row = seedBobby(db, 'pending');
    const before = clone(db.Attendances);
    expect(await resend(row.Id)).toMatchObject({
      ok: false,
      kind: 'confirmation-not-sent',
      reason: 'refused',
      call: SEND,
      status: 403,
      saved: { action: 'resend', attendanceId: row.Id },
    });
    expect(rock.writes.order()).toEqual([SEND]);
    expect(db.Attendances).toEqual(before);
  });

  it('a resend retried under the same id after a failed send does not send again', async () => {
    install({ writes: { [SEND]: 500 } });
    const row = seedBobby(db, 'pending');
    const first = await resend(row.Id, 'resend-retry-001');
    rock.writes.setFault(SEND, null);
    expect(await resend(row.Id, 'resend-retry-001')).toEqual(first);
    expect(sends()).toHaveLength(1);
    // A new request is a new ask.
    expect(await resend(row.Id)).toMatchObject({ ok: true, data: { confirmation: 'sent' } });
    expect(sends()).toHaveLength(2);
  });

  it('a resend repeated under the same id sends once', async () => {
    const row = seedBobby(db, 'pending');
    expect(await resend(row.Id, 'resend-twice-001')).toMatchObject({ ok: true, replayed: false });
    expect(await resend(row.Id, 'resend-twice-001')).toMatchObject({ ok: true, replayed: true });
    expect(sends()).toHaveLength(1);
  });

  it('marking accepted never sends a confirmation request', async () => {
    const row = seedBobby(db, 'pending');
    expect(await markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: row.Id })).toMatchObject({ ok: true });
    expect(rock.writes.order()).toEqual([CONFIRM]);
  });

  it('never uses the obsolete email send or the confirmed add', async () => {
    const row = seedBobby(db, 'pending');
    await resend(row.Id);
    await assign({ personId: CARA });
    expect(rock.writes.calls.some((c) => /SendConfirmationEmail|AddConfirmed/.test(c.path))).toBe(false);
  });
});

describe('monthly and yearly Rock schedules', () => {
  const sends = () => rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonSendConfirmationCommunication');
  /** Replaces a schedule's repeat rule, whatever it was, and optionally adds lines before it. */
  const setRule = (scheduleId: number, rule: string, extra = '') => {
    const schedule = db.Schedules.find((s) => s.Id === scheduleId)!;
    schedule.iCalendarContent = schedule.iCalendarContent.replace(/RRULE:[^\r\n]*/, () => `${extra}${rule}`);
  };
  // The world's Sundays are 2026-12-06, -13, -20 and -27: the first Sunday of December is the 6th.
  const overflow = (date: string, extra: Record<string, unknown> = {}) =>
    assign({ locationId: 1002, scheduleId: 560, date, ...extra });

  it('writes on the date a monthly rule runs, and sends the confirmation', async () => {
    setRule(560, 'RRULE:FREQ=MONTHLY;BYDAY=1SU');
    expect(await overflow('2026-12-06')).toMatchObject({ ok: true, data: { status: 'needs-response', confirmation: 'sent' } });
    expect(rock.writes.order()).toEqual([ADD, SEND]);
  });

  it('refuses the dates a monthly rule does not run, writing and sending nothing', async () => {
    setRule(560, 'RRULE:FREQ=MONTHLY;BYDAY=1SU');
    for (const date of ['2026-12-13', '2026-12-20', '2026-12-27']) {
      expect(await overflow(date)).toMatchObject({ ok: false, kind: 'not-running' });
    }
    expect(rock.writes.calls).toEqual([]);
  });

  it('refuses a monthly date Rock excludes, and the occurrence after it still writes', async () => {
    setRule(560, 'RRULE:FREQ=MONTHLY;BYDAY=1SU', 'EXDATE:20261206/P1D\r\n');
    expect(await overflow('2026-12-06')).toMatchObject({ ok: false, kind: 'not-running' });
    expect(rock.writes.calls).toEqual([]);
    setRule(560, 'RRULE:FREQ=MONTHLY;BYDAY=1SU;INTERVAL=1', 'EXDATE:20261206/P1D\r\n');
    jest.setSystemTime(new Date('2027-01-02T08:00:00+08:00'));
    expect(await overflow('2027-01-03')).toMatchObject({ ok: true });
  });

  it('honors a monthly day-of-month rule and a last-Sunday position', async () => {
    setRule(560, 'RRULE:FREQ=MONTHLY;BYMONTHDAY=20');
    expect(await overflow('2026-12-20')).toMatchObject({ ok: true });
    expect(await overflow('2026-12-13', { personId: CARA })).toMatchObject({ ok: false, kind: 'not-running' });
    setRule(560, 'RRULE:FREQ=MONTHLY;BYDAY=SU;BYSETPOS=-1');
    expect(await overflow('2026-12-27', { personId: CARA })).toMatchObject({ ok: true });
    expect(await overflow('2026-12-20', { personId: ANA })).toMatchObject({ ok: false, kind: 'not-running' });
  });

  it('writes on the date a yearly rule runs and refuses the others', async () => {
    setRule(560, 'RRULE:FREQ=YEARLY;BYMONTH=12;BYMONTHDAY=20');
    expect(await overflow('2026-12-20')).toMatchObject({ ok: true });
    expect(await overflow('2026-12-13', { personId: CARA })).toMatchObject({ ok: false, kind: 'not-running' });
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonAddPending')).toHaveLength(1);
  });

  it('still refuses a schedule whose repeat rule cannot be expanded', async () => {
    setRule(560, 'RRULE:FREQ=HOURLY;INTERVAL=2');
    expect(await overflow('2026-12-06')).toMatchObject({ ok: false, kind: 'not-running' });
    expect(rock.writes.calls).toEqual([]);
  });

  it('moves into a monthly service on a date it runs, and refuses one it does not', async () => {
    const source = seedBobby(db, 'confirmed');
    const move = (toScheduleId: number) =>
      moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: source.Id, date: '2026-12-06', toLocationId: 1002, toScheduleId });
    setRule(560, 'RRULE:FREQ=MONTHLY;BYDAY=2SU');
    expect(await move(560)).toMatchObject({ ok: false, kind: 'not-running' });
    expect(rock.writes.calls).toEqual([]);
    setRule(560, 'RRULE:FREQ=MONTHLY;BYDAY=1SU');
    expect(await move(560)).toMatchObject({ ok: true, data: { confirmation: 'sent' } });
    expect(rock.writes.order()).toEqual([ADD, REMOVE, SEND]);
  });

  it('resends and accepts only an entry whose monthly service still runs that day', async () => {
    const row = seedBobby(db, 'pending');
    const resend = () => resendLeaderConfirmation({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: row.Id });
    const accept = () => markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: row.Id });
    setRule(557, 'RRULE:FREQ=MONTHLY;BYDAY=2SU;UNTIL=20270329T000000');
    expect(await resend()).toMatchObject({ ok: false, kind: 'not-running' });
    expect(await accept()).toMatchObject({ ok: false, kind: 'not-running' });
    expect(rock.writes.calls).toEqual([]);
    setRule(557, 'RRULE:FREQ=MONTHLY;BYDAY=1SU;UNTIL=20270329T000000');
    expect(await resend()).toMatchObject({ ok: true });
    expect(sends()).toHaveLength(1);
  });

  it('counts an assignment at a monthly service as a conflict on the day it runs, and not on the days it does not', async () => {
    // Ana is confirmed at 11:30 here on 2026-12-06 and Overflow runs at the same time.
    setRule(557, 'RRULE:FREQ=MONTHLY;BYDAY=1SU;UNTIL=20270329T000000');
    expect(await overflow('2026-12-06', { personId: ANA })).toMatchObject({ ok: false, kind: 'conflict' });
    expect(rock.writes.calls).toEqual([]);
    setRule(557, 'RRULE:FREQ=MONTHLY;BYDAY=2SU;UNTIL=20270329T000000');
    expect(await overflow('2026-12-06', { personId: ANA })).toMatchObject({ ok: true });
  });
});

describe('read-only viewers and non-leader staff: every leader write action refuses them', () => {
  // Ana is a plain member of 5001 MNL Audio. Zed is MNL Org Chart staff with no team of their own, so 5001 is readable only through their campus.
  // Both can read the grid of 5001, and neither leads it, so every write for it must answer exactly as for a team that does not exist.
  const NOT_FOUND = { ok: false, kind: 'not-found', error: 'That team was not found.' };
  const WINDOW = { from: '2026-12-06', to: '2026-12-27' };
  const ids = () => ({
    accepted: rowOf(db, 9001, ANA).Id as number,
    pending: attendancesExcept(db, []).find((a: any) => a.OccurrenceId === 9001 && a.PersonAliasId === BEN * 10 && a.RSVP === 3)!.Id as number,
  });

  /** Every exposed leader write, for team 5001, with otherwise valid requests. */
  const writes = (extra: Record<string, unknown> = {}) => {
    const { accepted, pending } = ids();
    const id = () => ({ clientRequestId: newRequestId(), groupId: 5001 });
    // Remove's request has no override field. The others take it.
    const withExtra = () => ({ ...id(), ...extra });
    return {
      assign: () => assignLeaderPerson({ ...withExtra(), locationId: 1001, scheduleId: 557, date: '2026-12-06', personId: BOBBY } as any),
      move: () => moveLeaderAssignment({ ...withExtra(), attendanceId: accepted, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 } as any),
      remove: () => removeLeaderAssignment({ ...id(), attendanceId: accepted } as any),
      resend: () => resendLeaderConfirmation({ ...withExtra(), attendanceId: pending } as any),
      markAccepted: () => markLeaderAssignmentAccepted({ ...withExtra(), attendanceId: pending } as any),
    };
  };

  beforeEach(() => {
    withViewers(db);
    install();
  });

  const people: [string, number, Record<string, unknown>][] = [
    ['a member with no lead role', ANA, {}],
    ['a member whose session also carries runsheet edit access', ANA, { rolesMap: { editor: ['5001'], viewer: ['5001'] }, access: { campusIds: [1], runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] } }],
    ['a non-leader staff member at the team\'s campus', ZED, {}],
    ['a staff member whose session claims a staff home campus and edit access', ZED, { rolesMap: { editor: ['5007'] }, access: { campusIds: [1], runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'], staffHomeCampus: 'MNL' } }],
  ];

  describe.each(people)('%s', (_label, personId, overrides) => {
    beforeEach(() => {
      mockSession.mockResolvedValue(leaderSession(personId, overrides));
    });

    it('can read the team\'s grid, so the refusals below are about writing and not about seeing', async () => {
      expect((await getViewerTeamGrid({ groupId: 5001, ...WINDOW })).ok).toBe(true);
    });

    it.each(['assign', 'move', 'remove', 'resend', 'markAccepted'] as const)('is refused by %s with the answer a missing team gets', async (action) => {
      const before = clone(db.Attendances);
      const result = await writes()[action]();
      expect(result).toEqual(NOT_FOUND);
      // Nothing was written, and nothing was read about the team's people, services or availability.
      expect(rock.writes.calls).toEqual([]);
      const read = new Set(rock.reads.calls.map((c) => c.path));
      for (const path of ['/PersonScheduleExclusions', '/Attendances', '/AttendanceOccurrences', '/Schedules', '/GroupLocations']) expect(read.has(path)).toBe(false);
      expect(clone(db.Attendances)).toEqual(before);
      expect(revalidate).not.toHaveBeenCalled();
    });

    it('is refused when the request overrides conflicts, so no availability or confirmation step is ever reached', async () => {
      const results = await Promise.all(
        Object.values(writes({ overrideConflicts: true })).map((run) => run()),
      );
      for (const result of results) expect(result).toEqual(NOT_FOUND);
      expect(rock.writes.calls.map((c) => c.path)).toEqual([]);
      expect(rock.writes.calls.some((c) => c.path === '/Attendances/ScheduledPersonSendConfirmationCommunication')).toBe(false);
    });

    it('is refused again on a replay of the same request id, never served from a stored success', async () => {
      const request = { clientRequestId: newRequestId(), groupId: 5001, ...{ locationId: 1001, scheduleId: 557, date: '2026-12-06', personId: BOBBY } };
      expect(await assignLeaderPerson(request)).toEqual(NOT_FOUND);
      expect(await assignLeaderPerson(request)).toEqual(NOT_FOUND);
      expect(rock.writes.calls).toEqual([]);
    });
  });

  it('refuses a member of a team that is not theirs even when they are a leader of another team', async () => {
    // Ana is made a Unit Head of 5003. That is no authority over 5001, where she is only a member.
    db.GroupMembers.push({ Id: 9700, GroupId: 5003, PersonId: ANA, GroupRoleId: 55, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
    mockSession.mockResolvedValue(leaderSession(ANA));
    expect(await writes().assign()).toEqual(NOT_FOUND);
    expect(await writes().remove()).toEqual(NOT_FOUND);
    expect(rock.writes.calls).toEqual([]);
  });

  it('still lets the same person write on the team they do lead, so the refusal is about the team and not the person', async () => {
    db.GroupMembers.push({ Id: 9701, GroupId: 5001, PersonId: VERA, GroupRoleId: 55, GroupTypeId: 23, GroupMemberStatus: 1, IsArchived: false });
    mockSession.mockResolvedValue(leaderSession(VERA));
    expect(await writes().assign()).toMatchObject({ ok: true, data: { action: 'assign' } });
    expect(rock.writes.order()).toEqual([ADD, SEND]);
  });

  it('refuses a signed-in person with no team and no staff node', async () => {
    mockSession.mockResolvedValue(leaderSession(NORA));
    for (const run of Object.values(writes())) expect(await run()).toEqual(NOT_FOUND);
    expect(rock.writes.calls).toEqual([]);
  });
});
