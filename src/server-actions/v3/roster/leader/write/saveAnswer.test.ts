/**
 * A real save, run inside Next's per-action store with the real next/cache: what it leaves there
 * decides whether the action's answer carries a render of the page.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';

// Next's stores need the global that its server sets up, before any of them is loaded.
Object.assign(globalThis, { AsyncLocalStorage });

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

const load = <T>(path: string) => jest.requireActual<T>(path);
const { workAsyncStorage } = load<any>('next/dist/server/app-render/work-async-storage.external');
const { revalidateTag } = load<typeof import('next/cache')>('next/cache');

type Harness = typeof import('@/server-actions/v3/roster/leader/write/leaderWriteHarness.testkit');
type World = typeof import('@/server-actions/v3/roster/leader/read/leaderWorld.testkit');
type Actions = typeof import('@/server-actions/v3/roster/leader/write/leaderWriteActions');
const { BOBBY, DATE_ONLY_TIMERS, installRock } = load<Harness>('@/server-actions/v3/roster/leader/write/leaderWriteHarness.testkit');
const { ME, leaderSession, leaderWorld } = load<World>('@/server-actions/v3/roster/leader/read/leaderWorld.testkit');
const { assignLeaderPerson } = load<Actions>('@/server-actions/v3/roster/leader/write/leaderWriteActions');
const { rockGet, rockPost, rockPut } = jest.requireMock<Record<'rockGet' | 'rockPost' | 'rockPut', any>>('@/server-actions/internal/rockFetch');
const { getRockSession } = jest.requireMock<{ getRockSession: any }>('@/auth0-hooks/server/getRockSession');

let db: FakeDb;

beforeEach(() => {
  jest.useFakeTimers(DATE_ONLY_TIMERS);
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  db = leaderWorld();
  getRockSession.mockResolvedValue(leaderSession(ME));
  installRock(db, { get: rockGet, put: rockPut, post: rockPost });
  // As the real rockFetch does: every write purges what was cached of Rock.
  for (const send of [rockPut, rockPost]) {
    const fake = send.getMockImplementation();
    send.mockImplementation(async (...args: unknown[]) => {
      const answer = await fake(...args);
      revalidateTag('rock-attendances');
      return answer;
    });
  }
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('the answer a save sends back', () => {
  it('purges what was cached of Rock and asks for no page render', async () => {
    const store = { route: '/roster', incrementalCache: {}, pathWasRevalidated: false, pendingRevalidatedTags: [] as string[] };
    const result = await workAsyncStorage.run(store, () =>
      assignLeaderPerson({ clientRequestId: 'save-answer-1', groupId: 5001, locationId: 1002, scheduleId: 557, date: '2026-12-06', personId: BOBBY }),
    );
    expect(result).toMatchObject({ ok: true });
    expect(store.pendingRevalidatedTags).toContain('rock-attendances');
    expect(store.pathWasRevalidated).toBe(false);
  });
});
