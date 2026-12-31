import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { PREACHER_NOTES_CHANGE_SUMMARY } from '@/lib/v3/store/redaction';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { v3GetChangeLog, v3GetVersionHistory, v3RecordChanges } from './changeLog';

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
  personId?: number;
  fullName?: string;
}) {
  const personId = options.personId ?? 101;
  return {
    personId,
    personIds: [personId],
    contact: {
      id: personId,
      fullName: options.fullName ?? 'Ana Cruz',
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

function configureStoreEnv(prefix = 'test_v3_') {
  process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
  process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
  process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = prefix;
}

function clearStoreEnv() {
  delete process.env.RUNSHEET_V3_STORE_URL;
  delete process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY;
  delete process.env.RUNSHEET_V3_STORE_TABLE_PREFIX;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
}

/** A Rock `ContentChannelItem` as `loadAttributes=simple` returns it. */
function rockItem(id: number, title: string, values: Record<string, string> = {}, order = 0) {
  return {
    Id: id,
    Title: title,
    Order: order,
    AttributeValues: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { Value: value }])),
  };
}

const PERSON = '0f8fad5b-d9cb-469f-a165-70867728950e';

/** What Rock returns for the channel's items. */
let rockItems: unknown[] = [];

describe('V3 store change log and version history server actions', () => {
  let mockFetch: jest.MockedFunction<typeof fetch>;

  beforeEach(() => {
    jest.clearAllMocks();
    configureStoreEnv();

    mockFetch = jest.fn() as jest.MockedFunction<typeof fetch>;
    global.fetch = mockFetch;

    rockItems = [];
    mockRockGet.mockImplementation(async (url: string) => {
      if (url === '/ContentChannelItems') return rockItems;
      if (url === '/ContentChannels/42') {
        return { Name: 'MNL Service // October 11, 2026 // 10AM', ContentChannelTypeId: 13 };
      }
      if (url === '/ContentChannels/99') {
        return { Name: 'Not a runsheet', ContentChannelTypeId: 7 };
      }
      return null;
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
  });

  describe('access control before touching the store', () => {
    it('denies unauthenticated callers for both reads and writes without calling fetch', async () => {
      mockGetRockSession.mockRejectedValue(new Error('FORBIDDEN'));

      const writeRes = await v3RecordChanges({
        channelId: 42,
        entries: [{ fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' }],
      });
      const readLogRes = await v3GetChangeLog(42);
      const readHistRes = await v3GetVersionHistory(42);

      expect(writeRes.success).toBe(false);
      expect(readLogRes.success).toBe(false);
      expect(readHistRes.success).toBe(false);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('denies a viewer attempting to write change log entries without calling fetch', async () => {
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: false }));

      const writeRes = await v3RecordChanges({
        channelId: 42,
        entries: [{ fieldKey: 'Title', beforeValue: 'Old', afterValue: 'New' }],
      });

      expect(writeRes.success).toBe(false);
      expect(writeRes.error).toMatch(/Only runsheet editors/i);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('denies a user from another campus for both reads and writes without calling fetch', async () => {
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'BNE', editor: true }));

      const writeRes = await v3RecordChanges({
        channelId: 42,
        entries: [{ fieldKey: 'Title', beforeValue: 'Old', afterValue: 'New' }],
      });
      const readLogRes = await v3GetChangeLog(42);
      const readHistRes = await v3GetVersionHistory(42);

      expect(writeRes.success).toBe(false);
      expect(writeRes.error).toMatch(/no longer exists/i);
      expect(readLogRes.success).toBe(false);
      expect(readLogRes.error).toMatch(/no longer exists/i);
      expect(readHistRes.success).toBe(false);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('denies a non-runsheet channel id without calling fetch', async () => {
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: true }));

      const readRes = await v3GetChangeLog(99);
      const writeRes = await v3RecordChanges({
        channelId: 99,
        entries: [{ fieldKey: 'Title', afterValue: 'Test' }],
      });

      expect(readRes.success).toBe(false);
      expect(writeRes.success).toBe(false);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('monotonic revision ordering and history reads', () => {
    it('records sequential batches with monotonic revisions per channel and reads them in descending revision order', async () => {
      mockGetRockSession.mockResolvedValue(
        makeSession({ campus: 'MNL', editor: true, personId: 505, fullName: 'Rico Tan' }),
      );

      let nextId = 1;
      const revisionsByChannel = new Map<number, number>();
      const storedLog: any[] = [];
      const storedSnapshots: any[] = [];

      mockFetch.mockImplementation(async (rawUrl, init) => {
        const url = String(rawUrl);
        expect((init?.headers as Record<string, string>)?.Authorization).toBe(
          'Bearer service-role-secret',
        );

        if (url.includes('/rest/v1/rpc/test_v3_append_changes')) {
          const body = JSON.parse(String(init?.body));
          const rev = (revisionsByChannel.get(body.p_channel_id) ?? 0) + 1;
          revisionsByChannel.set(body.p_channel_id, rev);

          const inserted = body.p_entries.map((entry: any, idx: number) => {
            const row = {
              id: nextId++,
              channel_id: body.p_channel_id,
              revision: rev,
              entry_index: idx,
              actor_person_id: body.p_actor_person_id,
              actor_display_name: body.p_actor_display_name,
              changed_at: `2026-10-11T02:0${rev}:00.000Z`,
              item_id: entry.item_id,
              field_key: entry.field_key,
              before_value: entry.before_value,
              after_value: entry.after_value,
              summary: entry.summary,
            };
            storedLog.push(row);
            return row;
          });

          if (body.p_snapshot) {
            storedSnapshots.push({
              id: nextId++,
              channel_id: body.p_channel_id,
              revision: rev,
              actor_person_id: body.p_actor_person_id,
              actor_display_name: body.p_actor_display_name,
              created_at: `2026-10-11T02:0${rev}:00.000Z`,
              summary: body.p_snapshot_summary || 'Runsheet updated',
              snapshot: body.p_snapshot,
            });
          }

          return makeJsonResponse(inserted);
        }

        if (url.includes('/rest/v1/test_v3_channel_revisions')) {
          const rev = revisionsByChannel.get(42) ?? 0;
          return makeJsonResponse([{ channel_id: 42, current_revision: rev, updated_at: '2026-10-11T02:02:00.000Z' }]);
        }

        if (url.includes('/rest/v1/test_v3_change_log')) {
          // Deliberately return out-of-order rows to verify client-side deterministic sorting too
          return makeJsonResponse([...storedLog]);
        }

        if (url.includes('/rest/v1/test_v3_version_snapshots')) {
          return makeJsonResponse([...storedSnapshots]);
        }

        throw new Error(`Unexpected fetch URL: ${url}`);
      });

      rockItems = [
        rockItem(10, 'Opening Welcome', { Duration: '5', Platform: PERSON }, 0),
        rockItem(11, 'Worship', { Notes: 'Bring acoustic guitar' }, 1),
      ];

      const first = await v3RecordChanges({
        channelId: 42,
        entries: [
          { itemId: 10, fieldKey: 'Title', beforeValue: 'Welcome', afterValue: 'Opening Welcome' },
          { itemId: 10, fieldKey: 'Duration', beforeValue: '3', afterValue: '5' },
        ],
        snapshot: { items: [{ id: 10, title: 'Opening Welcome' }] },
        snapshotSummary: 'Updated welcome segment',
      });

      const second = await v3RecordChanges({
        channelId: 42,
        entries: [{ itemId: 11, fieldKey: 'Notes', beforeValue: '', afterValue: 'Bring acoustic guitar' }],
        snapshot: { items: [{ id: 10, title: 'Opening Welcome' }, { id: 11, notes: 'Bring acoustic guitar' }] },
        snapshotSummary: 'Added worship note',
      });

      expect(first.success).toBe(true);
      expect(first.available).toBe(true);
      expect(first.revision).toBe(1);
      expect(second.success).toBe(true);
      expect(second.revision).toBe(2);

      // Viewer on the same campus can read the change log and version history
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: false, personId: 606 }));

      const logRes = await v3GetChangeLog(42);
      expect(logRes.success).toBe(true);
      expect(logRes.available).toBe(true);
      expect(logRes.currentRevision).toBe(2);
      expect(logRes.entries?.map((e) => `${e.revision}:${e.entryIndex}:${e.fieldKey}`)).toEqual([
        '2:0:Notes',
        '1:1:Duration',
        '1:0:Title',
      ]);
      expect(logRes.entries?.[0]).toMatchObject({
        channelId: 42,
        revision: 2,
        actorPersonId: 505,
        actorDisplayName: 'Rico Tan',
        itemId: 11,
        fieldKey: 'Notes',
        beforeValue: null,
        afterValue: 'Bring acoustic guitar',
      });

      const historyRes = await v3GetVersionHistory(42);
      expect(historyRes.success).toBe(true);
      expect(historyRes.available).toBe(true);
      expect(historyRes.currentRevision).toBe(2);
      expect(historyRes.snapshots?.map((s) => s.revision)).toEqual([2, 1]);
      expect(historyRes.snapshots?.every((s) => Object.keys(s.snapshot).length > 0)).toBe(true);
      // The raw key of the person on Platform goes to an editor, and not to a viewer (issue 497).
      expect(JSON.stringify(historyRes)).not.toContain(PERSON);
      expect(JSON.stringify(historyRes)).toContain('Unknown person');
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: true }));
      expect(JSON.stringify(await v3GetVersionHistory(42))).toContain(PERSON);
    });
  });

  describe('preacher-note redaction', () => {
    it('strips restricted preacher-note values and custom summaries before sending to fetch', async () => {
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: true }));

      let capturedRpcBody: any = null;
      mockFetch.mockImplementation(async (_rawUrl, init) => {
        capturedRpcBody = JSON.parse(String(init?.body));
        return makeJsonResponse([
          {
            id: 1,
            channel_id: 42,
            revision: 1,
            entry_index: 0,
            actor_person_id: 101,
            actor_display_name: 'Ana Cruz',
            changed_at: '2026-10-11T02:00:00.000Z',
            item_id: null,
            field_key: 'PreacherNotes',
            before_value: null,
            after_value: null,
            summary: PREACHER_NOTES_CHANGE_SUMMARY,
          },
        ]);
      });

      const res = await v3RecordChanges({
        channelId: 42,
        entries: [
          {
            itemId: null,
            fieldKey: 'PreacherNotes',
            beforeValue: '[{"name":"OldSecret.pdf","path":"BinaryFile/11111111-1111-1111-1111-111111111111"}]',
            afterValue: '[{"name":"NewSecret.pdf","path":"BinaryFile/22222222-2222-2222-2222-222222222222"}]',
            summary: 'Replaced OldSecret.pdf with NewSecret.pdf',
          },
        ],
        snapshot: {
          title: 'MNL Service',
          PreacherNotes: [{ name: 'NewSecret.pdf', path: 'BinaryFile/22222222-2222-2222-2222-222222222222' }],
        },
      });

      expect(res.success).toBe(true);
      expect(capturedRpcBody).not.toBeNull();
      expect(capturedRpcBody.p_entries).toEqual([
        {
          item_id: null,
          field_key: 'PreacherNotes',
          before_value: null,
          after_value: null,
          summary: 'Preacher notes changed',
        },
      ]);

      const serializedBody = JSON.stringify(capturedRpcBody);
      expect(serializedBody).not.toContain('OldSecret');
      expect(serializedBody).not.toContain('NewSecret');
      expect(serializedBody).not.toContain('11111111-1111-1111-1111-111111111111');
      expect(serializedBody).not.toContain('22222222-2222-2222-2222-222222222222');
    });
  });

  describe('entries are checked against Rock and recorded history', () => {
    let rpcBodies: any[];
    let latestValueRows: any[];

    beforeEach(() => {
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: true }));
      rpcBodies = [];
      latestValueRows = [];
      mockFetch.mockImplementation(async (rawUrl, init) => {
        const url = String(rawUrl);
        if (url.includes('/rest/v1/test_v3_change_log')) return makeJsonResponse(latestValueRows);
        rpcBodies.push(JSON.parse(String(init?.body)));
        return makeJsonResponse([]);
      });
    });

    it('rejects preacher-note text relabelled as an ordinary field that Rock does not hold', async () => {
      rockItems = [rockItem(10, 'Welcome', { Lighting: 'Warm' })];

      for (const entry of [
        { itemId: 10, fieldKey: 'Title', beforeValue: 'Welcome', afterValue: 'SecretSermonText' },
        { itemId: 10, fieldKey: 'Lighting', afterValue: 'SecretSermonText' },
        { itemId: 10, fieldKey: 'MadeUpField', afterValue: 'SecretSermonText' },
        { itemId: null, fieldKey: 'Title', afterValue: 'SecretSermonText' },
        { itemId: 77, fieldKey: 'Title', afterValue: 'SecretSermonText' },
      ]) {
        const res = await v3RecordChanges({ channelId: 42, entries: [entry] });
        expect(res).toEqual({ success: false, available: true, error: 'Change entries do not match the saved runsheet.' });
      }
      expect(rpcBodies).toEqual([]);
    });

    it('records Rock values and the last recorded before value, ignoring caller text and snapshots', async () => {
      rockItems = [rockItem(10, 'Opening Welcome', { PreacherNotes: 'SecretRockNote' })];
      latestValueRows = [{ item_id: 10, field_key: 'Title', after_value: 'Welcome' }];

      const res = await v3RecordChanges({
        channelId: 42,
        entries: [
          {
            itemId: 10,
            fieldKey: 'Title',
            beforeValue: 'SecretSermonText',
            afterValue: 'Opening Welcome',
            summary: 'SecretSermonText',
            itemLabel: 'SecretSermonText',
          },
        ],
        snapshot: { title: 'SecretSermonText' },
        snapshotSummary: 'SecretSermonText',
      });

      expect(res.success).toBe(true);
      expect(rpcBodies).toHaveLength(1);
      const body = rpcBodies[0];
      expect(JSON.stringify(body)).not.toMatch(/Secret/);
      expect(body.p_entries).toEqual([
        {
          item_id: 10,
          field_key: 'Title',
          before_value: 'Welcome',
          after_value: 'Opening Welcome',
          summary: 'Updated Title on "Opening Welcome"',
        },
      ]);
      expect(body.p_snapshot).toEqual({ items: [{ id: 10, title: 'Opening Welcome', order: 0, attributeValues: {} }] });
      expect(body.p_snapshot_summary).toBeNull();
    });

    it('rejects a deleted-item entry whose field is not in recorded history', async () => {
      rockItems = [];
      latestValueRows = [{ item_id: 12, field_key: 'Title', after_value: 'Old row' }];

      for (const entry of [
        { itemId: 999999, fieldKey: 'Pastor says SecretSermonText', afterValue: null },
        { itemId: 12, fieldKey: 'Pastor says SecretSermonText', afterValue: null },
      ]) {
        expect(await v3RecordChanges({ channelId: 42, entries: [entry] })).toMatchObject({ success: false });
      }
      expect(rpcBodies).toEqual([]);
    });

    it('stores restricted entries under the fixed PreacherNotes key, never the caller text', async () => {
      await v3RecordChanges({
        channelId: 42,
        entries: [{ itemId: null, fieldKey: 'PreacherNotes: SecretSermonText', afterValue: 'SecretSermonText' }],
      });

      expect(rpcBodies).toHaveLength(1);
      expect(rpcBodies[0].p_entries).toEqual([
        { item_id: null, field_key: 'PreacherNotes', before_value: null, after_value: null, summary: 'Preacher notes changed' },
      ]);
      expect(JSON.stringify(rpcBodies[0])).not.toContain('SecretSermonText');
    });

    it('records nothing when a replayed entry matches the last recorded value', async () => {
      rockItems = [rockItem(10, 'B')];
      latestValueRows = [{ item_id: 10, field_key: 'Title', after_value: 'B' }];

      const res = await v3RecordChanges({ channelId: 42, entries: [{ itemId: 10, fieldKey: 'Title', afterValue: 'B' }] });

      expect(res).toEqual({ success: true, available: true, revision: null, entries: [] });
      expect(rpcBodies).toEqual([]);
    });

    it('records a deleted item with no after value, and rejects one that claims a value', async () => {
      rockItems = [];
      latestValueRows = [{ item_id: 12, field_key: 'Title', after_value: 'Old row' }];

      expect((await v3RecordChanges({ channelId: 42, entries: [{ itemId: 12, fieldKey: 'Title', afterValue: 'x' }] })).success).toBe(false);
      const res = await v3RecordChanges({ channelId: 42, entries: [{ itemId: 12, fieldKey: 'Title', afterValue: null }] });

      expect(res.success).toBe(true);
      expect(rpcBodies).toHaveLength(1);
      expect(rpcBodies[0].p_entries[0]).toMatchObject({ item_id: 12, before_value: 'Old row', after_value: null });
    });
  });

  describe('unconfigured store path', () => {
    it('returns an explicit unavailable state for authorized callers without calling fetch', async () => {
      clearStoreEnv();
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: true }));

      const writeRes = await v3RecordChanges({
        channelId: 42,
        entries: [{ fieldKey: 'Title', afterValue: 'Updated' }],
      });
      const logRes = await v3GetChangeLog(42);
      const historyRes = await v3GetVersionHistory(42);

      expect(writeRes).toEqual({
        success: true,
        available: false,
        reason: 'unconfigured',
        revision: null,
        entries: [],
      });
      expect(logRes).toEqual({
        success: true,
        available: false,
        reason: 'unconfigured',
        currentRevision: 0,
        entries: [],
      });
      expect(historyRes).toEqual({
        success: true,
        available: false,
        reason: 'unconfigured',
        currentRevision: 0,
        snapshots: [],
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('still denies unauthorized callers even when the store is not configured', async () => {
      clearStoreEnv();
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'BNE', editor: true }));

      const res = await v3GetChangeLog(42);
      expect(res.success).toBe(false);
      expect(res.error).toMatch(/no longer exists/i);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('degrades cleanly to unconfigured when RUNSHEET_V3_STORE_TABLE_PREFIX is invalid', async () => {
      configureStoreEnv('Bad-Prefix');
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: true }));

      const res = await v3GetChangeLog(42);
      expect(res).toEqual({
        success: true,
        available: false,
        reason: 'unconfigured',
        currentRevision: 0,
        entries: [],
      });
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('input validation, query parameters, malformed payloads, and HTTP errors', () => {
    it('forwards sinceRevision and limit query parameters to PostgREST', async () => {
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: false }));

      const urls: string[] = [];
      mockFetch.mockImplementation(async (rawUrl) => {
        const url = String(rawUrl);
        urls.push(url);
        return makeJsonResponse([]);
      });

      const res = await v3GetChangeLog(42, { limit: 25, sinceRevision: 4 });
      expect(res.success).toBe(true);
      const changeLogUrl = urls.find((u) => u.includes('/rest/v1/test_v3_change_log'));
      expect(changeLogUrl).toBeDefined();
      expect(changeLogUrl).toContain('limit=25');
      expect(changeLogUrl).toContain('revision=gt.4');
      expect(changeLogUrl).not.toContain('or=');
    });

    it('forwards an older-page cursor as a (revision, entry_index) filter alongside sinceRevision', async () => {
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: false }));

      const urls: string[] = [];
      mockFetch.mockImplementation(async (rawUrl) => {
        urls.push(String(rawUrl));
        return makeJsonResponse([]);
      });

      const res = await v3GetChangeLog(42, { limit: 500, sinceRevision: 4, before: { revision: 9, entryIndex: 3 } });
      expect(res.success).toBe(true);
      const changeLogUrl = new URL(urls.find((u) => u.includes('/rest/v1/test_v3_change_log'))!);
      expect(changeLogUrl.searchParams.get('revision')).toBe('gt.4');
      expect(changeLogUrl.searchParams.get('or')).toBe('(revision.lt.9,and(revision.eq.9,entry_index.lt.3))');
      expect(changeLogUrl.searchParams.get('order')).toBe('revision.desc,entry_index.desc');
    });

    it('rejects invalid inputs (empty entries, blank fieldKey, bad limits, int4 overflow) before calling fetch', async () => {
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: true }));

      expect((await v3RecordChanges({ channelId: 42, entries: [] })).success).toBe(false);
      expect(
        (await v3RecordChanges({ channelId: 42, entries: [{ fieldKey: '   ' }] })).success,
      ).toBe(false);
      expect(
        (await v3RecordChanges({ channelId: 42, entries: [{ itemId: 2_147_483_648, fieldKey: 'Title' }] }))
          .success,
      ).toBe(false);
      expect((await v3GetChangeLog(0)).success).toBe(false);
      expect((await v3GetChangeLog(42, { limit: 0 })).success).toBe(false);
      expect((await v3GetChangeLog(42, { sinceRevision: -1 })).success).toBe(false);
      expect((await v3GetChangeLog(42, { before: { revision: -1, entryIndex: 0 } })).success).toBe(false);
      expect((await v3GetChangeLog(42, { before: { revision: 3, entryIndex: 1.5 } })).success).toBe(false);
      expect(
        (await v3GetChangeLog(42, { before: { revision: 3, entryIndex: 1, extra: 'x' } as never })).success,
      ).toBe(false);
      expect((await v3GetVersionHistory(42, { limit: 0 })).success).toBe(false);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('handles non-array 200 JSON responses without throwing and surfaces PostgREST 5xx as structured errors', async () => {
      mockGetRockSession.mockResolvedValue(makeSession({ campus: 'MNL', editor: true }));

      mockFetch.mockResolvedValue(makeJsonResponse({ message: 'unexpected object' }, 200));
      const logRes = await v3GetChangeLog(42);
      expect(logRes.success).toBe(true);
      expect(logRes.currentRevision).toBe(0);
      expect(logRes.entries).toEqual([]);

      mockFetch.mockResolvedValue(makeJsonResponse({ message: 'db down' }, 503));
      rockItems = [rockItem(10, 'X')];
      const writeErr = await v3RecordChanges({
        channelId: 42,
        entries: [{ itemId: 10, fieldKey: 'Title', afterValue: 'X' }],
      });
      const logErr = await v3GetChangeLog(42);
      const histErr = await v3GetVersionHistory(42);

      expect(writeErr).toMatchObject({ success: false, available: true });
      expect(logErr).toMatchObject({ success: false, available: true });
      expect(histErr).toMatchObject({ success: false, available: true });
    });
  });
});
