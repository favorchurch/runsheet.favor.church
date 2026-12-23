import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getLeaderTeamGrid, searchLeaderPicker } from '@/server-actions/v3/roster/leader/read/leaderReadActions';
import * as writes from '@/server-actions/v3/roster/leader/write/leaderWriteActions';
import { POST as grid } from '../grid/route';
import { POST as people } from '../people/route';
import { POST as send } from '../send/route';

jest.mock('@/server-actions/v3/roster/leader/read/leaderReadActions', () => ({
  getLeaderTeamGrid: jest.fn(),
  searchLeaderPicker: jest.fn(),
}));
jest.mock('@/server-actions/v3/roster/leader/write/leaderWriteActions', () => ({
  assignLeaderPerson: jest.fn(),
  removeLeaderAssignment: jest.fn(),
  moveLeaderAssignment: jest.fn(),
  resendLeaderConfirmation: jest.fn(),
  markLeaderAssignmentAccepted: jest.fn(),
}));

type Answer = (input: unknown) => Promise<unknown>;
const mocked = (fn: unknown) => fn as jest.Mock<Answer>;
const readGrid = mocked(getLeaderTeamGrid);
const readPeople = mocked(searchLeaderPicker);
const assign = mocked(writes.assignLeaderPerson);
const remove = mocked(writes.removeLeaderAssignment);

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://app.example/api/v3/roster/x', {
    method: 'POST',
    headers: { host: 'app.example', origin: 'https://app.example', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  readGrid.mockResolvedValue({ ok: true, data: 'grid' });
  readPeople.mockResolvedValue({ ok: true, data: 'people' });
  assign.mockResolvedValue({ ok: true, data: 'assigned' });
  remove.mockResolvedValue({ ok: true, data: 'removed' });
});

describe.each<[string, typeof grid, typeof readGrid, object]>([
  ['grid', grid, readGrid, { groupId: 1, from: '2026-12-01', to: '2026-12-31' }],
  ['people', people, readPeople, { groupId: 1, query: 'Secret Name' }],
])('POST /api/v3/roster/%s', (_name, route, read, body) => {
  it('passes the body to the same read, and answers private, no-store', async () => {
    const response = await route(post(body));
    expect(read).toHaveBeenCalledWith(body);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toMatchObject({ ok: true });
  });

  it.each([
    ['signed-out', 401],
    ['refused', 403],
    ['read-failed', 502],
  ])('keeps the read’s own %s answer, with status %i', async (kind, status) => {
    read.mockResolvedValue({ ok: false, kind, error: 'x' });
    const response = await route(post(body));
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ kind });
  });

  it('refuses another origin without reading anything', async () => {
    for (const origin of ['https://evil.example', 'null']) {
      const response = await route(post(body, { origin }));
      expect(response.status).toBe(403);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    }
    expect(read).not.toHaveBeenCalled();
  });

  it('goes by x-forwarded-host where a proxy sets it, as server actions do', async () => {
    const proxied = { host: 'internal:8000', 'x-forwarded-host': 'app.example, internal' };
    expect((await route(post(body, proxied))).status).toBe(200);
    expect((await route(post(body, { ...proxied, 'x-forwarded-host': 'other.example' }))).status).toBe(403);
  });

  it('refuses a body that is not JSON', async () => {
    expect((await route(post('{'))).status).toBe(400);
    expect(read).not.toHaveBeenCalled();
  });
});

describe('POST /api/v3/roster/send', () => {
  const changes = [
    { action: 'assign', request: { clientRequestId: 'a' } },
    { action: 'remove', request: { clientRequestId: 'b' } },
  ];

  it('writes each change in the order made, one at a time, under its own id', async () => {
    const order: string[] = [];
    assign.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push('assign');
      return { ok: true };
    });
    remove.mockImplementation(async () => {
      order.push('remove');
      return { ok: false, kind: 'duplicate' };
    });
    const response = await send(post({ changes }));
    expect(order).toEqual(['assign', 'remove']);
    expect(assign).toHaveBeenCalledWith({ clientRequestId: 'a' });
    expect(remove).toHaveBeenCalledWith({ clientRequestId: 'b' });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ ok: true, results: [{ ok: true }, { ok: false, kind: 'duplicate' }] });
  });

  it('goes on after a write that throws', async () => {
    assign.mockRejectedValue(new Error('boom'));
    const response = await send(post({ changes }));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(await response.json()).toMatchObject({ results: [null, { ok: true }] });
  });

  describe('a change marked as following an unfinished one', () => {
    const behind = [
      { action: 'assign', request: { clientRequestId: 'a' }, follows: true },
      { action: 'remove', request: { clientRequestId: 'b' } },
    ];
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    /** Sends, and lets the retry waits pass. */
    const sendThrough = async (body: unknown) => {
      const response = send(post(body));
      await jest.advanceTimersByTimeAsync(60_000);
      return (await response).json();
    };

    it('is written after the unmarked ones, and answered in the order asked', async () => {
      const order: string[] = [];
      assign.mockImplementation(async () => {
        order.push('assign');
        return { ok: true, data: 'assigned' };
      });
      remove.mockImplementation(async () => {
        order.push('remove');
        return { ok: true, data: 'removed' };
      });
      const answered = await sendThrough({ changes: behind });
      expect(order).toEqual(['remove', 'assign']);
      expect(answered.results).toEqual([
        { ok: true, data: 'assigned' },
        { ok: true, data: 'removed' },
      ]);
    });

    it.each(['duplicate', 'stale', 'not-found', 'conflict'])('is asked again, unchanged, while refused as %s', async (kind) => {
      assign.mockResolvedValueOnce({ ok: false, kind }).mockResolvedValueOnce({ ok: false, kind });
      const answered = await sendThrough({ changes: behind });
      // The same request each time: same id, and no override added.
      expect(assign.mock.calls).toEqual([[{ clientRequestId: 'a' }], [{ clientRequestId: 'a' }], [{ clientRequestId: 'a' }]]);
      expect(answered.results[0]).toEqual({ ok: true, data: 'assigned' });
    });

    it('is given up after a short time, with the last refusal as its answer', async () => {
      assign.mockResolvedValue({ ok: false, kind: 'duplicate' });
      const answered = await sendThrough({ changes: behind });
      expect(answered.results[0]).toEqual({ ok: false, kind: 'duplicate' });
      expect(assign.mock.calls.length).toBeGreaterThan(5);
      expect(assign.mock.calls.length).toBeLessThanOrEqual(21);
    });

    it.each(['past', 'blackout', 'refused', 'unconfirmed'])('is not asked again when refused as %s', async (kind) => {
      assign.mockResolvedValue({ ok: false, kind });
      await sendThrough({ changes: behind });
      expect(assign).toHaveBeenCalledTimes(1);
    });

    const two = [behind[0], { action: 'remove', request: { clientRequestId: 'c' }, follows: true }];

    it('is finished, retries and all, before the next marked one is written', async () => {
      const order: string[] = [];
      assign.mockImplementation(async () => {
        order.push('assign');
        return order.length === 1 ? { ok: false, kind: 'duplicate' } : { ok: true };
      });
      remove.mockImplementation(async () => {
        order.push('remove');
        return { ok: true };
      });
      await sendThrough({ changes: two });
      expect(order).toEqual(['assign', 'assign', 'remove']);
    });

    it('shares one short window with the other marked ones, each still written', async () => {
      assign.mockResolvedValue({ ok: false, kind: 'duplicate' });
      remove.mockResolvedValue({ ok: false, kind: 'stale' });
      let done = false;
      const response = send(post({ changes: two })).then((r) => {
        done = true;
        return r;
      });
      await jest.advanceTimersByTimeAsync(22_000);
      expect(done).toBe(true);
      expect(remove).toHaveBeenCalledTimes(1);
      expect((await (await response).json()).results).toHaveLength(2);
    });

    it('is not waited for past the request’s own time, after slow writes before it', async () => {
      remove.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 45_000)));
      assign.mockResolvedValue({ ok: false, kind: 'duplicate' });
      await sendThrough({ changes: behind });
      expect(assign).toHaveBeenCalledTimes(1);
    });

    it('waits for the removal it follows to show in the leader’s own grid read', async () => {
      const grid = (ids: number[]) => ({ ok: true, data: { occurrences: [{ cells: [{ occupants: ids.map((attendanceId) => ({ attendanceId })) }] }] } });
      readGrid.mockResolvedValueOnce(grid([9])).mockResolvedValueOnce({ ok: false, kind: 'read-failed' }).mockResolvedValue(grid([8]));
      const awaits = { groupId: 1, attendanceId: 9, date: '2026-12-20' };
      await sendThrough({ changes: [{ ...behind[0], awaits }] });
      expect(readGrid.mock.calls).toEqual(Array(3).fill([{ groupId: 1, from: '2026-12-20', to: '2026-12-20' }]));
      expect(assign).toHaveBeenCalledTimes(1);
      expect(assign.mock.invocationCallOrder[0]).toBeGreaterThan(readGrid.mock.invocationCallOrder[2]);
    });

    it('is the only kind asked again', async () => {
      remove.mockResolvedValue({ ok: false, kind: 'stale' });
      await sendThrough({ changes: behind });
      expect(remove).toHaveBeenCalledTimes(1);
    });
  });

  it('refuses another origin without writing anything', async () => {
    expect((await send(post({ changes }, { origin: 'https://evil.example' }))).status).toBe(403);
    expect(assign).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it.each([
    ['no changes', { changes: [] }],
    ['an unknown action', { changes: [{ action: 'wipe', request: {} }] }],
    ['extra fields', { changes, also: 1 }],
    ['more than fifty', { changes: Array.from({ length: 51 }, () => changes[0]) }],
  ])('refuses %s', async (_what, body) => {
    expect((await send(post(body))).status).toBe(400);
    expect(assign).not.toHaveBeenCalled();
  });
});
