import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import {
  v3GetChannelAwareness,
  v3GetPresence,
  v3GetSeenMarker,
  v3HeartbeatPresence,
  v3LeavePresence,
  v3MarkChannelSeen,
} from './awareness';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({
  getRockSession: jest.fn(),
}));

jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
}));

jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({
  fetchGrowSchedules: jest.fn(async () => []),
}));

const mockGetRockSession = jest.mocked(getRockSession);
const mockRockGet = jest.mocked(rockGet);

const originalEnv = { ...process.env };
const originalFetch = global.fetch;

function makeSession(options: {
  campus: 'MNL' | 'BNE';
  editor: boolean;
  personId: number;
  fullName: string;
}) {
  return {
    personId: options.personId,
    personIds: [options.personId],
    contact: {
      id: options.personId,
      fullName: options.fullName,
    },
    rolesMap: options.editor ? { editor: ['7001'], viewer: ['7001'] } : { viewer: ['7001'] },
    access: {
      runsheetCampuses: [options.campus],
      runsheetEditCampuses: options.editor ? [options.campus] : [],
    },
  } as any;
}

function makeJsonResponse(payload: unknown, status = 200): Response {
  const body = payload === null ? '' : JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  } as Response;
}

describe('V3 store presence and seen-marker server actions', () => {
  let mockFetch: jest.MockedFunction<typeof fetch>;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
    process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
    process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'test_v3_';

    mockFetch = jest.fn() as jest.MockedFunction<typeof fetch>;
    global.fetch = mockFetch;

    mockRockGet.mockImplementation(async (url: string) => {
      if (url === '/ContentChannels/42') {
        return { Name: 'MNL Service // October 11, 2026 // 10AM', ContentChannelTypeId: 13 };
      }
      return null;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
  });

  it('denies callers without channel view access before touching the store', async () => {
    mockGetRockSession.mockResolvedValue(
      makeSession({ campus: 'BNE', editor: true, personId: 201, fullName: 'Brisbane Editor' }),
    );

    const hb = await v3HeartbeatPresence({ channelId: 42, mode: 'viewing' });
    const leave = await v3LeavePresence(42);
    const getPres = await v3GetPresence(42);
    const markSeen = await v3MarkChannelSeen({ channelId: 42, revision: 3 });
    const getSeen = await v3GetSeenMarker(42);
    const awareness = await v3GetChannelAwareness(42);

    expect(hb.success).toBe(false);
    expect(leave.success).toBe(false);
    expect(getPres.success).toBe(false);
    expect(markSeen.success).toBe(false);
    expect(getSeen.success).toBe(false);
    expect(awareness.success).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('records 45s presence heartbeat, clamps non-editors to viewing, and excludes expired entries after 45s', async () => {
    const baseMs = Date.parse('2026-10-11T02:00:00.000Z');
    jest.spyOn(Date, 'now').mockReturnValue(baseMs);

    mockGetRockSession.mockResolvedValue(
      makeSession({ campus: 'MNL', editor: false, personId: 301, fullName: 'Viewer One' }),
    );

    let capturedUpsertBody: any = null;
    mockFetch.mockImplementation(async (rawUrl, init) => {
      const url = String(rawUrl);
      if (init?.method === 'POST' && url.includes('/rest/v1/test_v3_presence')) {
        capturedUpsertBody = JSON.parse(String(init.body));
        return makeJsonResponse(capturedUpsertBody);
      }
      if (init?.method === 'GET' && url.includes('/rest/v1/test_v3_presence')) {
        return makeJsonResponse([
          // Active user (just heartbeated)
          capturedUpsertBody[0],
          // Expired user (46s ago)
          {
            channel_id: 42,
            person_id: 999,
            display_name: 'Stale User',
            mode: 'editing',
            editing_item_id: 77,
            last_heartbeat_at: new Date(baseMs - 46_000).toISOString(),
            expires_at: new Date(baseMs - 1_000).toISOString(),
          },
        ]);
      }
      throw new Error(`Unexpected fetch: ${init?.method} ${url}`);
    });

    // Viewer tries to send mode: 'editing', which must be clamped to 'viewing'
    const res = await v3HeartbeatPresence({ channelId: 42, mode: 'editing', editingItemId: 55 });

    expect(res.success).toBe(true);
    expect(res.available).toBe(true);
    expect(capturedUpsertBody[0]).toMatchObject({
      channel_id: 42,
      person_id: 301,
      display_name: 'Viewer One',
      mode: 'viewing',
      editing_item_id: null,
      last_heartbeat_at: '2026-10-11T02:00:00.000Z',
      expires_at: '2026-10-11T02:00:45.000Z',
    });
    expect(res.activeUsers).toHaveLength(1);
    expect(res.activeUsers?.[0].personId).toBe(301);
  });

  it('tracks seen markers per person and channel and computes unseen state in awareness', async () => {
    const baseMs = Date.parse('2026-10-11T02:05:00.000Z');
    jest.spyOn(Date, 'now').mockReturnValue(baseMs);

    const seenByKey = new Map<string, any>();

    mockFetch.mockImplementation(async (rawUrl, init) => {
      const url = String(rawUrl);
      if (url.includes('/rest/v1/test_v3_channel_revisions')) {
        return makeJsonResponse([{ channel_id: 42, current_revision: 5, updated_at: '2026-10-11T02:04:00.000Z' }]);
      }
      if (init?.method === 'POST' && url.includes('/rest/v1/test_v3_seen_markers')) {
        const rows = JSON.parse(String(init.body));
        for (const row of rows) {
          seenByKey.set(`${row.channel_id}:${row.person_id}`, row);
        }
        return makeJsonResponse(rows);
      }
      if (init?.method === 'GET' && url.includes('/rest/v1/test_v3_seen_markers')) {
        const all = Array.from(seenByKey.values());
        if (url.includes('person_id=eq.')) {
          const match = /person_id=eq\.(\d+)/.exec(url);
          const pid = match ? Number(match[1]) : 0;
          return makeJsonResponse(all.filter((r) => r.person_id === pid));
        }
        return makeJsonResponse(all);
      }
      if (init?.method === 'GET' && url.includes('/rest/v1/test_v3_presence')) {
        return makeJsonResponse([]);
      }
      throw new Error(`Unexpected fetch: ${init?.method} ${url}`);
    });

    // Person 401 marks channel 42 seen at current revision (5)
    mockGetRockSession.mockResolvedValue(
      makeSession({ campus: 'MNL', editor: false, personId: 401, fullName: 'Person One' }),
    );
    const markOne = await v3MarkChannelSeen({ channelId: 42 });
    expect(markOne.success).toBe(true);
    expect(markOne.seenMarker?.lastSeenRevision).toBe(5);
    expect(markOne.seenMarker?.personId).toBe(401);

    const awarenessOne = await v3GetChannelAwareness(42);
    expect(awarenessOne.success).toBe(true);
    expect(awarenessOne.available).toBe(true);
    expect(awarenessOne.awareness?.hasUnseenChanges).toBe(false);
    expect(awarenessOne.awareness?.seenMarker?.personId).toBe(401);

    // Person 402 marks channel 42 seen only up to revision 3 -> still has unseen changes
    mockGetRockSession.mockResolvedValue(
      makeSession({ campus: 'MNL', editor: true, personId: 402, fullName: 'Person Two' }),
    );
    await v3MarkChannelSeen({ channelId: 42, revision: 3 });

    const awarenessTwo = await v3GetChannelAwareness(42);
    expect(awarenessTwo.success).toBe(true);
    expect(awarenessTwo.awareness?.hasUnseenChanges).toBe(true);
    expect(awarenessTwo.awareness?.seenMarker?.lastSeenRevision).toBe(3);
    expect(awarenessTwo.awareness?.seenMarkers).toHaveLength(2);
  });

  it('returns an explicit unavailable state when the store is not configured', async () => {
    delete process.env.RUNSHEET_V3_STORE_URL;
    delete process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    mockGetRockSession.mockResolvedValue(
      makeSession({ campus: 'MNL', editor: false, personId: 301, fullName: 'Viewer One' }),
    );

    const hb = await v3HeartbeatPresence({ channelId: 42 });
    const pres = await v3GetPresence(42);
    const seen = await v3MarkChannelSeen({ channelId: 42, revision: 1 });
    const awareness = await v3GetChannelAwareness(42);

    expect(hb).toEqual({
      success: true,
      available: false,
      reason: 'unconfigured',
      entry: null,
      activeUsers: [],
    });
    expect(pres).toEqual({
      success: true,
      available: false,
      reason: 'unconfigured',
      activeUsers: [],
    });
    expect(seen).toEqual({
      success: true,
      available: false,
      reason: 'unconfigured',
      seenMarker: null,
    });
    expect(awareness).toEqual({
      success: true,
      available: false,
      reason: 'unconfigured',
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('preserves editing mode for editors, supports leave/getPresence/getSeenMarker, rejects int4/bigint overflow, and handles 5xx errors', async () => {
    const baseMs = Date.parse('2026-10-11T02:10:00.000Z');
    jest.spyOn(Date, 'now').mockReturnValue(baseMs);

    mockGetRockSession.mockResolvedValue(
      makeSession({ campus: 'MNL', editor: true, personId: 505, fullName: 'Editor Rico' }),
    );

    // Int4 / bigint overflow rejected before fetch
    expect(
      (await v3HeartbeatPresence({ channelId: 42, mode: 'editing', editingItemId: 2_147_483_648 })).success,
    ).toBe(false);
    expect((await v3MarkChannelSeen({ channelId: 42, revision: 1e20 })).success).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();

    const calls: Array<{ method: string; url: string; body?: any }> = [];
    mockFetch.mockImplementation(async (rawUrl, init) => {
      const url = String(rawUrl);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });

      if (method === 'POST' && url.includes('/rest/v1/test_v3_presence')) {
        return makeJsonResponse(body);
      }
      if (method === 'GET' && url.includes('/rest/v1/test_v3_presence')) {
        return makeJsonResponse([
          {
            channel_id: 42,
            person_id: 505,
            display_name: 'Editor Rico',
            mode: 'editing',
            editing_item_id: 88,
            last_heartbeat_at: new Date(baseMs).toISOString(),
            expires_at: new Date(baseMs + 45_000).toISOString(),
          },
        ]);
      }
      if (method === 'DELETE' && url.includes('/rest/v1/test_v3_presence')) {
        return makeJsonResponse(null, 204);
      }
      if (method === 'GET' && url.includes('/rest/v1/test_v3_seen_markers')) {
        return makeJsonResponse([
          {
            channel_id: 42,
            person_id: 505,
            display_name: 'Editor Rico',
            last_seen_revision: 7,
            seen_at: new Date(baseMs).toISOString(),
          },
        ]);
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    const hbRes = await v3HeartbeatPresence({ channelId: 42, mode: 'editing', editingItemId: 88 });
    expect(hbRes.success).toBe(true);
    expect(hbRes.entry).toMatchObject({ mode: 'editing', editingItemId: 88 });

    const presRes = await v3GetPresence(42);
    expect(presRes.success).toBe(true);
    expect(presRes.activeUsers).toHaveLength(1);
    expect(presRes.activeUsers?.[0]).toMatchObject({ mode: 'editing', editingItemId: 88 });

    const leaveRes = await v3LeavePresence(42);
    expect(leaveRes.success).toBe(true);
    const deleteCall = calls.find((c) => c.method === 'DELETE');
    expect(deleteCall?.url).toContain('channel_id=eq.42');
    expect(deleteCall?.url).toContain('person_id=eq.505');

    const seenRes = await v3GetSeenMarker(42);
    expect(seenRes.success).toBe(true);
    expect(seenRes.seenMarker).toMatchObject({ channelId: 42, personId: 505, lastSeenRevision: 7 });

    // PostgREST 5xx returns structured failure without throwing
    mockFetch.mockResolvedValue(makeJsonResponse({ message: 'error' }, 500));
    expect(await v3GetPresence(42)).toMatchObject({ success: false, available: true });
    expect(await v3LeavePresence(42)).toMatchObject({ success: false, available: true });
    expect(await v3GetSeenMarker(42)).toMatchObject({ success: false, available: true });
  });
});
