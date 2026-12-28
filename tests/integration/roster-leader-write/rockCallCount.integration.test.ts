/**
 * What one save costs Rock, before and after it stopped re-reading the page.
 *
 * Before: the write, then the page render that came back in the action's answer (my roster, leader
 * scope, viewer scope), then the grid read again and the editor's people read again. After: the
 * write alone. The same in-memory Rock answers both, and every rockGet, rockPost and rockPut counts.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet, rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import type { FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { getLeaderScope, getLeaderTeamGrid, searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { BOBBY, DATE_ONLY_TIMERS, installRock, newRequestId, seedBobby } from '@/server-actions/v3/roster/leader/write/leaderWriteHarness.testkit';
import { ME, leaderSession, leaderWorld } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearIdempotencyForTests } from '@/server-actions/v3/roster/leader/write/idempotency';
import {
  assignLeaderPerson,
  moveLeaderAssignment,
  removeLeaderAssignment,
} from '@/server-actions/v3/roster/leader/write/leaderWriteActions';
import { getMyAssignments } from '@/server-actions/v3/roster/rosterActions';
import { getViewerScope } from '@/server-actions/v3/roster/viewer/viewerReadActions';
import { revalidatePath } from 'next/cache';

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

const mocks = { get: jest.mocked(rockGet), put: jest.mocked(rockPut), post: jest.mocked(rockPost) };
const calls = () => mocks.get.mock.calls.length + mocks.put.mock.calls.length + mocks.post.mock.calls.length;

let db: FakeDb;

beforeEach(() => {
  jest.useFakeTimers(DATE_ONLY_TIMERS);
  clearLeaderRefusedLookupsForTests();
  clearIdempotencyForTests();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = leaderWorld();
  jest.mocked(getRockSession).mockResolvedValue(leaderSession(ME));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const ok = <T extends { ok?: boolean; success?: boolean }>(result: T): T => {
  if (result.ok === false || result.success === false) throw new Error(JSON.stringify(result));
  return result;
};

async function count(run: () => Promise<unknown>) {
  const before = calls();
  await run();
  return calls() - before;
}

/** The reads that followed every save, for the cell the change was made in. */
async function readsThatFollowed() {
  const slot = { groupId: 5001, locationId: 1002, scheduleId: 557, date: '2026-12-06' };
  const page = await count(async () => {
    ok(await getMyAssignments({ from: '2026-12-01', to: '2027-12-31' }));
    ok(await getLeaderScope());
    ok(await getViewerScope());
  });
  const grid = await count(async () => ok(await getLeaderTeamGrid({ groupId: 5001, from: '2026-11-06', to: '2027-02-28' })));
  const people = await count(async () => ok(await searchLeaderPicker({ ...slot, query: '' })));
  return { page, grid, people };
}

/**
 * What each write costs in Rock calls. The same before and after: what went is everything that followed it.
 * Remove and move read their assignment and its occurrence a second time under the roster lock.
 */
const WRITE_CALLS = { add: 16, remove: 13, move: 22 } as const;

/** Bobby's seeded assignment, for the changes that act on one. */
let held = 0;

const CASES = {
  add: () =>
    assignLeaderPerson({ clientRequestId: newRequestId(), groupId: 5001, locationId: 1002, scheduleId: 557, date: '2026-12-06', personId: BOBBY }),
  remove: () => removeLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: held }),
  move: () =>
    moveLeaderAssignment({ clientRequestId: newRequestId(), groupId: 5001, attendanceId: held, date: '2026-12-06', toLocationId: 1002, toScheduleId: 557 }),
} as const;

describe('Rock calls for one save', () => {
  it.each(Object.keys(CASES) as (keyof typeof CASES)[])('%s costs the write alone, fewer than before', async (name) => {
    if (name !== 'add') held = seedBobby(db).Id;
    installRock(db, mocks);
    const write = await count(async () => ok(await CASES[name]()));
    // The page re-read, the grid and the people list: none of them is part of a save now.
    const followed = await readsThatFollowed();
    const before = write + followed.page + followed.grid + followed.people;
    process.stdout.write(`ROCKCALLS ${name} write=${write} page=${followed.page} grid=${followed.grid} people=${followed.people} before=${before} after=${write}\n`);
    expect(followed.page).toBeGreaterThan(0);
    expect(followed.grid).toBeGreaterThan(0);
    expect(followed.people).toBeGreaterThan(0);
    expect(write).toBeLessThanOrEqual(WRITE_CALLS[name]);
    expect(write).toBeLessThan(before);
    // A revalidated path would put the page's reads back into this save's answer.
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});