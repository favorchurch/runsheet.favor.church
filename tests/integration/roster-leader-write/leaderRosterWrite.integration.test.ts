/**
 * The leader roster mutations end to end, through the server actions, over an
 * in-memory Rock: the read surfaces show each write's effect, and a write never
 * changes what it was not aimed at.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet, rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import type { FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { getLeaderTeamGrid, searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { BEN, CARA, ME, attendance, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearIdempotencyForTests } from '@/server-actions/v3/roster/leader/write/idempotency';
import {
  assignLeaderPerson,
  markLeaderAssignmentAccepted,
  moveLeaderAssignment,
  removeLeaderAssignment,
} from '@/server-actions/v3/roster/leader/write/leaderWriteActions';
import {
  BOBBY,
  DATE_ONLY_TIMERS,
  addOccurrence,
  installRock,
  newRequestId,
  rowOf,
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
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));

const mockSession = jest.mocked(getRockSession);
const mocks = { get: jest.mocked(rockGet), put: jest.mocked(rockPut), post: jest.mocked(rockPost) };

let db: FakeDb;
let rock: ReturnType<typeof installRock>;

const install = (setup: RockSetup = {}) => {
  rock = installRock(db, mocks, setup);
};

beforeEach(() => {
  jest.useFakeTimers(DATE_ONLY_TIMERS);
  clearLeaderRefusedLookupsForTests();
  clearIdempotencyForTests();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = leaderWorld();
  install();
  mockSession.mockResolvedValue(leaderSession(ME));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const okData = <T>(result: { ok: boolean; data?: T }): T => {
  if (!result.ok) throw new Error(`expected ok, got ${JSON.stringify(result)}`);
  return result.data as T;
};

/** One team's grid for one date, reduced to who is in which cell: `<scheduleId>/<locationId>` -> [name:status]. */
async function cells(groupId: number, date = '2026-12-06') {
  const grid = okData(await getLeaderTeamGrid({ groupId, from: date, to: date }));
  const out: Record<string, string[]> = {};
  for (const o of grid.occurrences) for (const c of o.cells) out[`${o.scheduleId}/${c.locationId}`] = c.occupants.map((p) => `${p.name}:${p.status}`);
  return { cells: out, grid };
}

describe('a leader filling a gap and keeping it right', () => {
  it('assigns from the picker, sees it pending, marks it accepted, then removes it and the gap returns', async () => {
    const start = await cells(5001);
    expect(start.cells['557/1002']).toEqual(['Ben Cruz:declined']);
    expect(start.grid.occurrences.find((o) => o.key === '557:2026-12-06')?.cells.find((c) => c.locationId === 1002)?.gap).toBe(true);

    const picker = okData(await searchLeaderPicker({ groupId: 5001, locationId: 1002, scheduleId: 557, date: '2026-12-06', query: 'cara' }));
    expect(picker.candidates[0]).toMatchObject({ name: 'Cara Diaz', unassignable: false });

    const assigned = okData(await assignLeaderPerson({ clientRequestId: newRequestId(), groupId: 5001, locationId: 1002, scheduleId: 557, date: '2026-12-06', personId: CARA }));
    expect(assigned.status).toBe('needs-response');
    const afterAssign = await cells(5001);
    expect(afterAssign.cells['557/1002']).toEqual(['Cara Diaz:needs-response', 'Ben Cruz:declined'].sort());
    // A pending request fills the gap, and Ben's decline stays until removed.
    expect(afterAssign.grid.occurrences.find((o) => o.key === '557:2026-12-06')?.cells.find((c) => c.locationId === 1002)?.gap).toBe(false);

    const picked = await searchLeaderPicker({ groupId: 5001, locationId: 1002, scheduleId: 557, date: '2026-12-06', query: 'cara' });
    expect(okData(picked).candidates[0]).toMatchObject({ unassignable: true, unassignableReason: 'already-assigned' });

    expect(okData(await markLeaderAssignmentAccepted({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: assigned.attendanceId })).status).toBe('confirmed');
    expect((await cells(5001)).cells['557/1002']).toContain('Cara Diaz:confirmed');

    okData(await removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: assigned.attendanceId }));
    const end = await cells(5001);
    expect(end.cells['557/1002']).toEqual(['Ben Cruz:declined']);
    expect(end.grid.occurrences.find((o) => o.key === '557:2026-12-06')?.cells.find((c) => c.locationId === 1002)?.gap).toBe(true);
  });

  it('a duplicate and a repeat leave one row and one request', async () => {
    const request = { clientRequestId: 'integration-dup-1', groupId: 5001, locationId: 1001, scheduleId: 557, date: '2026-12-06', personId: BOBBY };
    expect(await assignLeaderPerson(request)).toMatchObject({ ok: true, replayed: false });
    expect(await assignLeaderPerson(request)).toMatchObject({ ok: true, replayed: true });
    expect(await assignLeaderPerson({ ...request, clientRequestId: newRequestId() })).toMatchObject({ ok: false, kind: 'duplicate' });
    // One add and one send for the one real request: the replay and the duplicate wrote and sent nothing.
    expect(rock.writes.order()).toEqual(['PUT /Attendances/ScheduledPersonAddPending', 'PUT /Attendances/ScheduledPersonSendConfirmationCommunication']);
    expect((await cells(5001)).cells['557/1001'].filter((p) => p.startsWith('Bobby'))).toEqual(['Bobby Lim:needs-response']);
  });
});

describe('changing one service time leaves the others alone', () => {
  it('moving the 11:30 assignment leaves the 3PM one and the Brisbane 9AM one untouched, in the grids', async () => {
    addOccurrence(db, 9101, 5001, 1001, 559, '2026-12-06');
    const eleven = attendance(9001, BOBBY, 'confirmed');
    const three = attendance(9101, BOBBY, 'confirmed');
    const nine = attendance(9009, BOBBY, 'pending');
    db.Attendances.push(eleven, three, nine);
    const mnlBefore = (await cells(5001)).cells;
    const bneBefore = (await cells(5002)).cells;
    expect(mnlBefore['559/1001']).toEqual(['Bobby Lim:confirmed']);
    expect(bneBefore['600/1003']).toContain('Bobby Lim:needs-response');

    okData(await moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: eleven.Id, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 }));

    const mnl = (await cells(5001)).cells;
    const bne = (await cells(5002)).cells;
    expect(mnl['557/1001']).not.toContain('Bobby Lim:confirmed');
    expect(mnl['557/1002']).toContain('Bobby Lim:needs-response');
    // 3PM and Brisbane 9AM are exactly as they were.
    expect(mnl['559/1001']).toEqual(mnlBefore['559/1001']);
    expect(mnl['559/1002']).toEqual(mnlBefore['559/1002']);
    expect(mnl['560/1002']).toEqual(mnlBefore['560/1002']);
    expect(bne).toEqual(bneBefore);
    // Only the move's two attendances were written.
    expect(rock.writes.order()).toEqual([
      'PUT /Attendances/ScheduledPersonAddPending',
      'PUT /Attendances/ScheduledPersonRemove',
      'PUT /Attendances/ScheduledPersonSendConfirmationCommunication',
    ]);
    const added = rowOf(db, 9002, BOBBY);
    expect(rock.writes.calls.map((c) => c.params)).toEqual([{ personId: BOBBY, attendanceOccurrenceId: 9002 }, { attendanceId: eleven.Id }, { attendanceId: added.Id }]);
    expect(db.Attendances.find((a) => a.Id === three.Id)).toMatchObject({ RSVP: 1, ScheduledToAttend: true });
    expect(db.Attendances.find((a) => a.Id === nine.Id)).toMatchObject({ RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false });
  });

  it('a partial move shows in the grid as two entries, and removing the original finishes it', async () => {
    const eleven = attendance(9001, BOBBY, 'confirmed');
    db.Attendances.push(eleven);
    install({ writes: { 'PUT /Attendances/ScheduledPersonRemove': 500 } });
    const result = await moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: eleven.Id, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 });
    expect(result).toMatchObject({ ok: false, kind: 'partial', move: { added: true, originalRemoved: false } });
    const both = (await cells(5001)).cells;
    expect(both['557/1001']).toContain('Bobby Lim:confirmed');
    expect(both['557/1002']).toContain('Bobby Lim:needs-response');

    rock.writes.setFault('PUT /Attendances/ScheduledPersonRemove', null);
    okData(await removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: eleven.Id }));
    const done = (await cells(5001)).cells;
    expect(done['557/1001']).not.toContain('Bobby Lim:confirmed');
    expect(done['557/1002']).toContain('Bobby Lim:needs-response');
  });
});

describe('blackouts, conflicts and the override', () => {
  it('the picker marks them and the write enforces them', async () => {
    const picker = okData(await searchLeaderPicker({ groupId: 5001, locationId: 1002, scheduleId: 560, date: '2026-12-06', query: 'ana' }));
    expect(picker.candidates[0].conflicts.length).toBeGreaterThan(0);
    const request = { groupId: 5001, locationId: 1002, scheduleId: 560, date: '2026-12-06', personId: picker.candidates[0].personId };
    expect(await assignLeaderPerson({ clientRequestId: newRequestId(), ...request })).toMatchObject({ ok: false, kind: 'conflict' });
    expect(rock.writes.calls).toEqual([]);
    expect(await assignLeaderPerson({ clientRequestId: newRequestId(), ...request, overrideConflicts: true })).toMatchObject({ ok: true });
    expect(await assignLeaderPerson({ clientRequestId: newRequestId(), ...request, personId: BEN, overrideConflicts: true })).toMatchObject({ ok: false, kind: 'blackout' });
  });
});

describe('refusal and retry', () => {
  it('a refused assign leaves the grid as it was, names the endpoint, and the retry lands', async () => {
    install({ writes: { 'PUT /Attendances/ScheduledPersonAddPending': 403 } });
    const before = (await cells(5001)).cells;
    const request = { clientRequestId: 'integration-retry-1', groupId: 5001, locationId: 1002, scheduleId: 557, date: '2026-12-06', personId: CARA };
    expect(await assignLeaderPerson(request)).toMatchObject({ ok: false, kind: 'refused', call: 'PUT /Attendances/ScheduledPersonAddPending', status: 403 });
    expect((await cells(5001)).cells).toEqual(before);
    rock.writes.setFault('PUT /Attendances/ScheduledPersonAddPending', null);
    expect(await assignLeaderPerson(request)).toMatchObject({ ok: true, replayed: false });
    expect((await cells(5001)).cells['557/1002']).toContain('Cara Diaz:needs-response');
  });
});

describe('a yearly Rock schedule without BYMONTH, through the write gate', () => {
  // The world's schedules start on 2026-08-16, so every date below falls outside DTSTART's month.
  const setRule = (scheduleId: number, rule: string) => {
    const schedule = db.Schedules.find((s) => s.Id === scheduleId)!;
    schedule.iCalendarContent = schedule.iCalendarContent.replace(/RRULE:[^\r\n]*/, () => rule);
  };
  const overflow = (date: string, extra: Record<string, unknown> = {}) =>
    assignLeaderPerson({ clientRequestId: newRequestId(), groupId: 5001, locationId: 1002, scheduleId: 560, date, personId: BOBBY, ...extra });

  it('accepts the Sundays across the year and refuses the days between', async () => {
    setRule(560, 'RRULE:FREQ=YEARLY;BYDAY=SU');
    const sundays = ['2026-12-06', '2026-12-27', '2027-01-03', '2027-03-07', '2027-07-04'];
    for (const date of sundays) {
      expect(await overflow(date)).toMatchObject({ ok: true, data: { status: 'needs-response' } });
    }
    expect(rock.writes.callsTo('PUT', '/Attendances/ScheduledPersonAddPending')).toHaveLength(sundays.length);
    rock.writes.calls.length = 0;
    for (const date of ['2026-12-07', '2026-12-30', '2027-03-08', '2027-07-05']) {
      expect(await overflow(date)).toMatchObject({ ok: false, kind: 'not-running' });
    }
    expect(rock.writes.calls).toEqual([]);
  });

  it('accepts the 20th of every month and refuses the other days', async () => {
    setRule(560, 'RRULE:FREQ=YEARLY;BYMONTHDAY=20');
    expect(await overflow('2026-12-20')).toMatchObject({ ok: true });
    expect(await overflow('2027-02-20')).toMatchObject({ ok: true });
    rock.writes.calls.length = 0;
    expect(await overflow('2026-12-19')).toMatchObject({ ok: false, kind: 'not-running' });
    expect(await overflow('2027-02-21')).toMatchObject({ ok: false, kind: 'not-running' });
    expect(rock.writes.calls).toEqual([]);
  });

  it('moves into the service on a Sunday outside the start month', async () => {
    setRule(560, 'RRULE:FREQ=YEARLY;BYDAY=SU');
    const source = attendance(9001, BOBBY, 'confirmed');
    db.Attendances.push(source);
    expect(
      await moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: source.Id, date: '2026-12-06', toLocationId: 1002, toScheduleId: 560 }),
    ).toMatchObject({ ok: true });
  });
});
