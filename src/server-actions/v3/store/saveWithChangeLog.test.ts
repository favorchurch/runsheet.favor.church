import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { v3SaveRunsheetWithHistory } from './saveWithChangeLog';

jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({
  rockBulkSaveRunsheetItems: jest.fn(),
}));

jest.mock('@/auth0-hooks/server/getRockSession', () => ({
  getRockSession: jest.fn(),
}));

jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
}));

jest.mock('@/server-actions/internal/rockGrowSchedules', () => ({
  fetchGrowSchedules: jest.fn(async () => []),
}));

const mockBulkSave = jest.mocked(rockBulkSaveRunsheetItems);
const mockGetRockSession = jest.mocked(getRockSession);
const mockRockGet = jest.mocked(rockGet);

const originalEnv = { ...process.env };
const originalFetch = global.fetch;

function makeJsonResponse(payload: unknown, status = 200): Response {
  const body = payload === null ? '' : JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  } as Response;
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

function configureStore() {
  process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
  process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
  process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'test_v3_';
}

/** Successive Rock item reads: the first is before the save, the last repeats for later reads. */
let rockReads: unknown[][] = [];

describe('v3SaveRunsheetWithHistory', () => {
  let mockFetch: jest.MockedFunction<typeof fetch>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockFetch = jest.fn() as jest.MockedFunction<typeof fetch>;
    global.fetch = mockFetch;

    mockGetRockSession.mockResolvedValue({
      personId: 505,
      personIds: [505],
      contact: { id: 505, fullName: 'Rico Tan' },
      rolesMap: { editor: ['7001'], viewer: ['7001'] },
      access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] },
    } as any);

    rockReads = [];
    mockRockGet.mockImplementation((async (url: string) => {
      if (url === '/ContentChannelItems') {
        if (rockReads.length === 0) throw new Error('unexpected Rock item read');
        return rockReads.length > 1 ? rockReads.shift() : rockReads[0];
      }
      return { Name: 'MNL Service // October 11, 2026 // 10AM', ContentChannelTypeId: 13 };
    }) as any);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
  });

  it('still saves to Rock and succeeds when the V3 store is not configured', async () => {
    delete process.env.RUNSHEET_V3_STORE_URL;
    delete process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    mockBulkSave.mockResolvedValue({
      success: true,
      results: [{ clientId: 10, rockId: 10, ok: true }],
    });

    const result = await v3SaveRunsheetWithHistory({
      channelId: 42,
      items: [],
      deletedItemIds: [],
      columns: [],
      changes: [{ itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' }],
    });

    expect(mockBulkSave).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(true);
    expect(result.storeAvailable).toBe(false);
    expect(result.storeUnavailableReason).toBe('unconfigured');
    expect(result.historyRecorded).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });


  describe('with the V3 store configured', () => {
    let capturedBody: any;

    beforeEach(() => {
      configureStore();
      mockBulkSave.mockResolvedValue({ success: true, results: [{ clientId: 10, rockId: 10, ok: true }] });
      capturedBody = null;
      mockFetch.mockImplementation(async (_rawUrl, init) => {
        capturedBody = JSON.parse(String(init?.body));
        return makeJsonResponse([
          {
            id: 1,
            channel_id: 42,
            revision: 7,
            entry_index: 0,
            actor_person_id: 505,
            actor_display_name: 'Rico Tan',
            changed_at: '2026-10-11T02:00:00.000Z',
            item_id: 10,
            field_key: 'Title',
            before_value: 'A',
            after_value: 'B',
            summary: 'Updated Title',
          },
        ]);
      });
    });

    it('records entries diffed from Rock before and after the save, redacting preacher notes', async () => {
      rockReads = [
        [rockItem(10, 'A', { PreacherNotes: 'SecretOld.pdf', Lighting: 'Warm' })],
        [rockItem(10, 'B', { PreacherNotes: 'SecretNew.pdf', Lighting: 'Warm' })],
      ];

      const result = await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [{ id: 10, title: 'B', order: 0, duration: 5, attributeValues: {} }],
        deletedItemIds: [],
        columns: [],
      });

      expect(result.success).toBe(true);
      expect(result.storeAvailable).toBe(true);
      expect(result.historyRecorded).toBe(true);
      expect(result.revision).toBe(7);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(capturedBody.p_entries).toEqual([
        { item_id: 10, field_key: 'Title', before_value: 'A', after_value: 'B', summary: 'Updated Title on "B"' },
        {
          item_id: 10,
          field_key: 'PreacherNotes',
          before_value: null,
          after_value: null,
          summary: 'Preacher notes changed',
        },
      ]);
      expect(JSON.stringify(capturedBody)).not.toContain('SecretOld');
      expect(JSON.stringify(capturedBody)).not.toContain('SecretNew');
    });

    it('ignores caller-authored changes, snapshots and summaries that Rock does not hold', async () => {
      rockReads = [[rockItem(10, 'A')], [rockItem(10, 'B')]];

      const result = await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [{ id: 10, title: 'B', order: 0, duration: 5, attributeValues: {} }],
        deletedItemIds: [],
        columns: [],
        changes: [
          { itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'SecretSermonText', summary: 'SecretSermonText' },
          { itemId: 11, fieldKey: 'Lighting', beforeValue: '', afterValue: 'SecretSermonText' },
        ],
        snapshot: { title: 'SecretSermonText', items: [{ Title: 'SecretSermonText' }] },
        snapshotSummary: 'SecretSermonText',
      });

      expect(result.historyRecorded).toBe(true);
      expect(JSON.stringify(capturedBody)).not.toContain('SecretSermonText');
      expect(capturedBody.p_entries).toEqual([
        { item_id: 10, field_key: 'Title', before_value: 'A', after_value: 'B', summary: 'Updated Title on "B"' },
      ]);
      expect(capturedBody.p_snapshot).toEqual({ items: [{ id: 10, title: 'B', order: 0, attributeValues: {} }] });
      expect(capturedBody.p_snapshot_summary).toBeNull();
    });

    it('records created and deleted items and leaves items the save did not touch out', async () => {
      mockBulkSave.mockResolvedValue({
        success: true,
        results: [{ clientId: 'tmp-1', rockId: 12, ok: true }],
      });
      rockReads = [
        [rockItem(10, 'Old row'), rockItem(20, 'Other editor before')],
        [rockItem(12, 'New row'), rockItem(20, 'Other editor after')],
      ];

      await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [{ id: 'tmp-1', isNew: true, title: 'New row', order: 0, duration: 5, attributeValues: {} }],
        deletedItemIds: [10],
        columns: [],
      });

      expect(capturedBody.p_entries.map((entry: any) => [entry.item_id, entry.before_value, entry.after_value])).toEqual([
        [10, 'Old row', null],
        [12, null, 'New row'],
      ]);
      expect(JSON.stringify(capturedBody)).not.toContain('Other editor');
    });

    it('records only the fields an incremental save wrote, not a concurrent change to another field', async () => {
      rockReads = [
        [rockItem(10, 'A', { Lighting: 'Warm' })],
        [rockItem(10, 'B', { Lighting: 'Other editor' })],
      ];

      await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [{ id: 10, title: 'B', order: 0, duration: 5, attributeValues: {}, changedKeys: ['title'] }],
        deletedItemIds: [],
        columns: [],
      });

      expect(capturedBody.p_entries.map((entry: any) => entry.field_key)).toEqual(['Title']);
      expect(JSON.stringify(capturedBody)).not.toContain('Other editor');
    });

    it('records a reorder-only save as an Order change', async () => {
      rockReads = [[rockItem(10, 'A', {}, 0)], [rockItem(10, 'A', {}, 3)]];

      const result = await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [{ id: 10, title: 'A', order: 3, duration: 5, attributeValues: {}, changedKeys: ['order'] }],
        deletedItemIds: [],
        columns: [],
      });

      expect(result.historyRecorded).toBe(true);
      expect(capturedBody.p_entries).toEqual([
        { item_id: 10, field_key: 'Order', before_value: '0', after_value: '3', summary: 'Updated Order on "A"' },
      ]);
    });

    it('skips the store write when Rock shows no change', async () => {
      rockReads = [[rockItem(10, 'A')]];

      const result = await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [{ id: 10, title: 'A', order: 0, duration: 5, attributeValues: {} }],
        deletedItemIds: [],
        columns: [],
        changes: [{ itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' }],
      });

      expect(result.success).toBe(true);
      expect(result.storeAvailable).toBe(true);
      expect(result.historyRecorded).toBe(false);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('keeps the Rock save successful and skips history when Rock cannot be read before the save', async () => {
      mockRockGet.mockImplementation((async (url: string) => {
        if (url === '/ContentChannelItems') throw new Error('Rock down');
        return { Name: 'MNL Service // October 11, 2026 // 10AM', ContentChannelTypeId: 13 };
      }) as any);

      const result = await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [{ id: 10, title: 'B', order: 0, duration: 5, attributeValues: {} }],
        deletedItemIds: [],
        columns: [],
      });

      expect(mockBulkSave).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      expect(result.historyRecorded).toBe(false);
      expect(result.storeError).toBeTruthy();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('keeps the Rock save successful if the V3 store returns an HTTP error', async () => {
      rockReads = [[rockItem(10, 'A')], [rockItem(10, 'B')]];
      mockFetch.mockResolvedValue(makeJsonResponse({ message: 'db down' }, 503));

      const result = await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [{ id: 10, title: 'B', order: 0, duration: 5, attributeValues: {} }],
        deletedItemIds: [],
        columns: [],
      });

      expect(result.success).toBe(true);
      expect(result.storeAvailable).toBe(true);
      expect(result.historyRecorded).toBe(false);
      expect(result.storeError).toBeTruthy();
    });

    it('does not touch the V3 store when the Rock save fails', async () => {
      rockReads = [[rockItem(10, 'A')]];
      mockBulkSave.mockResolvedValue({
        success: false,
        results: [],
        error: 'Unauthorized: Only runsheet editors can perform this action.',
      });

      const result = await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [{ id: 10, title: 'B', order: 0, duration: 5, attributeValues: {} }],
        deletedItemIds: [],
        columns: [],
      });

      expect(result.success).toBe(false);
      expect(result.historyRecorded).toBe(false);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('builds the snapshot from Rock and strips preacher-note attributes from it', async () => {
      rockReads = [
        [rockItem(10, 'A', { PreacherNotes: 'SecretRockValue', Lighting: 'Warm' })],
        [rockItem(10, 'B', { PreacherNotes: 'SecretRockValue', Lighting: 'Warm' })],
      ];

      await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [{ id: 10, title: 'B', order: 0, duration: 5, attributeValues: {} }],
        deletedItemIds: [],
        columns: [],
        snapshot: {},
      });

      expect(JSON.stringify(capturedBody)).not.toContain('SecretRockValue');
      expect(capturedBody.p_snapshot).toEqual({
        items: [{ id: 10, title: 'B', order: 0, attributeValues: { Lighting: 'Warm' } }],
      });
      expect(capturedBody.p_snapshot_summary).toBeNull();
    });

    it('uses the fixed snapshot summary when a preacher-note change is recorded', async () => {
      rockReads = [
        [rockItem(10, 'A', { PreacherNotes: 'SecretOld' })],
        [rockItem(10, 'A', { PreacherNotes: 'SecretNew' })],
      ];

      await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [{ id: 10, title: 'A', order: 0, duration: 5, attributeValues: {} }],
        deletedItemIds: [],
        columns: [],
        snapshot: {},
        snapshotSummary: 'Sermon note: SecretSermonText',
      });

      expect(capturedBody.p_snapshot_summary).toBe('Preacher notes changed');
      expect(JSON.stringify(capturedBody)).not.toMatch(/Secret/);
    });
  });

  it('saves to Rock and reports unconfigured when URL and key are set but the table prefix is unset', async () => {
    process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
    process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
    delete process.env.RUNSHEET_V3_STORE_TABLE_PREFIX;
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    mockBulkSave.mockResolvedValue({
      success: true,
      results: [{ clientId: 10, rockId: 10, ok: true }],
    });

    const result = await v3SaveRunsheetWithHistory({
      channelId: 42,
      items: [],
      deletedItemIds: [],
      columns: [],
      changes: [{ itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' }],
    });
    warnSpy.mockRestore();

    expect(mockBulkSave).toHaveBeenCalledTimes(1);
    expect(result.success).toBe(true);
    expect(result.storeAvailable).toBe(false);
    expect(result.storeUnavailableReason).toBe('unconfigured');
    expect(result.historyRecorded).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('keeps the Rock save successful and degrades to unavailable when table prefix is invalid', async () => {
    process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
    process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
    process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'Invalid-Prefix';

    mockBulkSave.mockResolvedValue({
      success: true,
      results: [{ clientId: 10, rockId: 10, ok: true }],
    });

    const result = await v3SaveRunsheetWithHistory({
      channelId: 42,
      items: [],
      deletedItemIds: [],
      columns: [],
      changes: [{ itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' }],
    });

    expect(result.success).toBe(true);
    expect(result.storeAvailable).toBe(false);
    expect(result.storeUnavailableReason).toBe('unconfigured');
    expect(result.historyRecorded).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
