/**
 * The page closes while a save is still in flight, with a change to the same person waiting. The
 * real queue, send route and write functions run over the in-memory Rock: the waiting change reaches
 * Rock first and must still land.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { POST as send } from '@/app/api/v3/roster/send/route';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet, rockPost, rockPut } from '@/server-actions/internal/rockFetch';
import { getLeaderScope } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import { clearLeaderRefusedLookupsForTests } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { ME, leaderSession, leaderWorld, leaderWorldOccurrenceDates } from '@/server-actions/v3/roster/leader/read/leaderWorld.testkit';
import { clearIdempotencyForTests } from '@/server-actions/v3/roster/leader/write/idempotency';
import { assignLeaderPerson, removeLeaderAssignment } from '@/server-actions/v3/roster/leader/write/leaderWriteActions';
import { BOBBY, DATE_ONLY_TIMERS, installRock, newRequestId, seedBobby } from '@/server-actions/v3/roster/leader/write/leaderWriteHarness.testkit';
import type { Change } from '@/v3/roster/leader/edit/editTypes';
import { createSaveQueue, type SaveServices } from '@/v3/roster/leader/saves/saveQueue';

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

beforeEach(() => {
  // The clock still runs, so that the route's bounded wait can end.
  jest.useFakeTimers({ ...DATE_ONLY_TIMERS, advanceTimers: true });
  clearLeaderRefusedLookupsForTests();
  clearIdempotencyForTests();
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(getRockSession).mockResolvedValue(leaderSession(ME));
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('leaving while a save is in flight', () => {
  // Rock refuses the add while a live entry stands, but not while a declined one does.
  it.each(['confirmed', 'declined'] as const)('ends with a %s person who was being removed, and was tapped back in, rostered once', async (state) => {
    const db = leaderWorld();
    const held = seedBobby(db, state);
    const occurrence = db.AttendanceOccurrences.find((o) => o.Id === held.OccurrenceId)!;
    const { writes } = installRock(db, mocks);
    // Rock is slow to take the removal: it lands only after the add has reached the server.
    let land!: () => void;
    const landed = new Promise<void>((resolve) => (land = resolve));
    mocks.put.mockImplementation(async (path: string, body?: unknown) => {
      if (path === '/Attendances/ScheduledPersonRemove') await landed;
      return writes.put(path, body as never);
    });

    const scope = await getLeaderScope();
    if (!scope.ok) throw new Error(scope.kind);
    const team = scope.data.teams.find((t) => t.groupId === occurrence.GroupId)!;
    const place = {
      locationId: occurrence.LocationId as number,
      scheduleId: occurrence.ScheduleId as number,
      date: leaderWorldOccurrenceDates.get(occurrence.Id)!,
      position: 'Position',
      service: 'Service',
      startTime: null,
    };

    const added: unknown[] = [];
    let response: Promise<Response> | undefined;
    let answered!: Promise<unknown>;
    const services = {
      remove: removeLeaderAssignment,
      assign: assignLeaderPerson,
      grid: async () => ({ ok: false, kind: 'read-failed', error: 'x' }),
      sendAway: (changes: unknown[]) => {
        response = send(
          new Request('https://app.example/api/v3/roster/send', {
            method: 'POST',
            headers: { host: 'app.example', origin: 'https://app.example' },
            body: JSON.stringify({ changes }),
          }),
        );
        answered = response.then(async (r) => {
          const { results } = await r.json();
          added.push(...results);
          return results;
        });
        return answered;
      },
    } as unknown as SaveServices;
    let writtenBeforeItLanded = -1;
    let sentBeforeItLanded = false;
    setTimeout(() => {
      sentBeforeItLanded = response !== undefined;
      writtenBeforeItLanded = mocks.put.mock.calls.filter(([path]) => path === '/Attendances/ScheduledPersonAddPending').length;
      land();
    }, 1_500);

    const queue = createSaveQueue({ makeId: newRequestId });
    const bobby = { personId: BOBBY, name: 'Bobby' };
    const remove: Change = { action: 'remove', subject: { ...bobby, attendanceId: held.Id as number }, at: place };
    queue.add({ team, change: remove, services });
    queue.add({ team, change: { action: 'assign', person: bobby, to: place, others: 0 }, services, hold: true });
    queue.leave();
    await answered;
    // The removal's own answer comes back too.
    while (queue.getSnapshot().items.length > 0) await new Promise((resolve) => setTimeout(resolve, 20));

    const live = db.Attendances.filter(
      (a) => a.PersonAliasId === BOBBY * 10 && a.OccurrenceId === held.OccurrenceId && (a.RequestedToAttend || a.ScheduledToAttend),
    );
    expect(sentBeforeItLanded).toBe(true);
    expect(writtenBeforeItLanded).toBe(0);
    expect(live).toHaveLength(1);
    expect(added).toEqual([expect.objectContaining({ ok: true })]);
    const sentTo = (path: string) => mocks.put.mock.calls.filter(([p]) => p === path).length;
    expect(sentTo('/Attendances/ScheduledPersonRemove')).toBe(1);
    expect(sentTo('/Attendances/ScheduledPersonAddPending')).toBe(1);
    queue.reset();
  });
});
