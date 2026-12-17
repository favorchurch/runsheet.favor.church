/**
 * Shared set-up for the leader mutation tests: the Rock world with a few
 * extra rows, and the read and write fakes wired to the mocked rockFetch.
 * Only the tests import this. Dates: the world's Sundays are 2026-12-06, -13,
 * -20 and -27, and "today" is pinned to 2026-12-04 by the tests that need it.
 */
import { fakeRock, type FakeDb, type FakeRockOptions } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { attendance, leaderWorld, leaderWorldOccurrenceDates } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { fakeRockWrites, type WriteFault } from '@/server-actions/v3/roster/leader/write/leaderWriteFake.testkit';

/** A guest with no assignments, no blackouts and no team. */
export const BOBBY = 206;
export const FIXED_NOW = new Date('2026-12-04T02:00:00Z');

/** Fakes only Date, so promises and timers behave normally. */
export const DATE_ONLY_TIMERS = {
  now: FIXED_NOW,
  doNotFake: [
    'hrtime',
    'nextTick',
    'performance',
    'queueMicrotask',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'requestIdleCallback',
    'cancelIdleCallback',
    'setImmediate',
    'clearImmediate',
    'setInterval',
    'clearInterval',
    'setTimeout',
    'clearTimeout',
  ] as any[],
};

let requestCounter = 0;
/** A fresh client request id. */
export const newRequestId = () => `req-${String(++requestCounter).padStart(6, '0')}-test`;

export function addOccurrence(db: FakeDb, Id: number, GroupId: number, LocationId: number, ScheduleId: number, date: string) {
  leaderWorldOccurrenceDates.set(Id, date);
  db.AttendanceOccurrences.push({ Id, GroupId, LocationId, ScheduleId, OccurrenceDate: `${date}T00:00:00` });
}

/** Bobby's rows by id, so a test can say which assignment it means. */
export function seedBobby(db: FakeDb, state: 'pending' | 'confirmed' | 'declined' | 'removed' = 'confirmed') {
  const row = attendance(9001, BOBBY, state);
  db.Attendances.push(row);
  return row;
}

export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** The attendances other than `ids`, as plain data. Equal before and after a write that touched only `ids`. */
export const attendancesExcept = (db: FakeDb, ids: number[]) => clone(db.Attendances.filter((a) => !ids.includes(a.Id)));

/** The newest attendance a person holds in an occurrence. */
export function rowOf(db: FakeDb, occurrenceId: number, personId: number) {
  return db.Attendances.filter((a) => a.OccurrenceId === occurrenceId && a.PersonAliasId === personId * 10).sort((a, b) => b.Id - a.Id)[0];
}

export interface RockSetup {
  /** Read faults: a path, or a path with a test of the query. */
  reads?: FakeRockOptions;
  writes?: Record<string, WriteFault>;
}

/**
 * Builds the fakes over `db` and points the mocked rockFetch at them. A read
 * fault may depend on whether a write was already sent (`afterWrites`).
 */
export function installRock(
  db: FakeDb,
  mocks: Record<'get' | 'put' | 'post', { mockImplementation(fn: any): unknown }>,
  setup: RockSetup = {},
) {
  const writes = fakeRockWrites(db, { faults: setup.writes });
  const reads = fakeRock(db, setup.reads);
  mocks.get.mockImplementation(reads.get as any);
  mocks.put.mockImplementation(writes.put as any);
  mocks.post.mockImplementation(writes.post as any);
  return { reads, writes };
}

export { fakeRock, leaderWorld };
