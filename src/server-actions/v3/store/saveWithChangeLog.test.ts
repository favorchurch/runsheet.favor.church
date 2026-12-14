import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { PREACHER_NOTES_ATTRIBUTE_GUID } from '@/lib/preacherNotes';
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

    mockRockGet.mockResolvedValue({
      Name: 'MNL Service // October 11, 2026 // 10AM',
      ContentChannelTypeId: 13,
    });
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

  it('saves to Rock and records redacted change log when the V3 store is configured', async () => {
    process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
    process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
    process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'test_v3_';

    mockBulkSave.mockResolvedValue({
      success: true,
      results: [{ clientId: 10, rockId: 10, ok: true }],
    });

    let capturedBody: any = null;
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
        {
          id: 2,
          channel_id: 42,
          revision: 7,
          entry_index: 1,
          actor_person_id: 505,
          actor_display_name: 'Rico Tan',
          changed_at: '2026-10-11T02:00:00.000Z',
          item_id: null,
          field_key: 'PreacherNotes',
          before_value: null,
          after_value: null,
          summary: 'Preacher notes changed',
        },
      ]);
    });

    const result = await v3SaveRunsheetWithHistory({
      channelId: 42,
      items: [],
      deletedItemIds: [],
      columns: [],
      changes: [
        { itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' },
        {
          itemId: null,
          fieldKey: 'PreacherNotes',
          beforeValue: 'SecretOld.pdf',
          afterValue: 'SecretNew.pdf',
          summary: 'Uploaded SecretNew.pdf',
        },
      ],
      snapshot: {
        title: 'MNL Service',
        PreacherNotes: [{ name: 'SecretNew.pdf', path: 'BinaryFile/deadbeef' }],
      },
    });

    expect(result.success).toBe(true);
    expect(result.storeAvailable).toBe(true);
    expect(result.historyRecorded).toBe(true);
    expect(result.revision).toBe(7);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(capturedBody.p_entries[1]).toEqual({
      item_id: null,
      field_key: 'PreacherNotes',
      before_value: null,
      after_value: null,
      summary: 'Preacher notes changed',
    });
    expect(JSON.stringify(capturedBody)).not.toContain('SecretOld');
    expect(JSON.stringify(capturedBody)).not.toContain('SecretNew');
    expect(JSON.stringify(capturedBody)).not.toContain('deadbeef');
  });

  it('does not touch the V3 store when the Rock save fails', async () => {
    process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
    process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
    process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'test_v3_';

    mockBulkSave.mockResolvedValue({
      success: false,
      results: [],
      error: 'Unauthorized: Only runsheet editors can perform this action.',
    });

    const result = await v3SaveRunsheetWithHistory({
      channelId: 42,
      items: [],
      deletedItemIds: [],
      columns: [],
      changes: [{ itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' }],
    });

    expect(result.success).toBe(false);
    expect(result.historyRecorded).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('keeps the Rock save successful if the V3 store returns an HTTP error', async () => {
    process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
    process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
    process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'test_v3_';

    mockBulkSave.mockResolvedValue({
      success: true,
      results: [{ clientId: 10, rockId: 10, ok: true }],
    });

    mockFetch.mockResolvedValue(makeJsonResponse({ message: 'db down' }, 503));

    const result = await v3SaveRunsheetWithHistory({
      channelId: 42,
      items: [],
      deletedItemIds: [],
      columns: [],
      changes: [{ itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' }],
    });

    expect(result.success).toBe(true);
    expect(result.storeAvailable).toBe(true);
    expect(result.historyRecorded).toBe(false);
    expect(result.storeError).toBeTruthy();
  });

  describe('restricted preacher notes in snapshots and snapshot summaries', () => {
    let capturedBody: any;

    beforeEach(() => {
      process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
      process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
      process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'test_v3_';
      mockBulkSave.mockResolvedValue({ success: true, results: [{ clientId: 10, rockId: 10, ok: true }] });
      capturedBody = null;
      mockFetch.mockImplementation(async (_rawUrl, init) => {
        capturedBody = JSON.parse(String(init?.body));
        return makeJsonResponse([]);
      });
    });

    it('strips Rock-shaped PascalCase attribute records from the RPC snapshot payload', async () => {
      const result = await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [],
        deletedItemIds: [],
        columns: [],
        changes: [{ itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' }],
        snapshot: {
          title: 'MNL Service',
          AttributeValues: [
            { AttributeKey: 'PreacherNotes', Value: 'SecretRockValue' },
            { Attribute: { Key: 'PreacherNotes' }, Value: 'SecretNestedValue' },
            { AttributeKey: 'Title', Value: 'Opening Worship' },
          ],
          Notes: { Key: 'PreacherNotes', Value: 'SecretObjectValue' },
        },
      });

      expect(result.historyRecorded).toBe(true);
      const body = JSON.stringify(capturedBody);
      expect(body).not.toContain('SecretRockValue');
      expect(body).not.toContain('SecretNestedValue');
      expect(body).not.toContain('SecretObjectValue');
      expect(capturedBody.p_snapshot).toEqual({
        title: 'MNL Service',
        AttributeValues: [{ AttributeKey: 'Title', Value: 'Opening Worship' }],
      });
    });

    it('replaces a caller snapshotSummary with the fixed text when a preacher-note change is present', async () => {
      await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [],
        deletedItemIds: [],
        columns: [],
        changes: [
          { itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' },
          { itemId: null, fieldKey: 'PreacherNotes', beforeValue: 'x', afterValue: 'y' },
        ],
        snapshot: { title: 'MNL Service' },
        snapshotSummary: 'Sermon note: SecretSermonText',
      });

      expect(capturedBody.p_snapshot_summary).toBe('Preacher notes changed');
      expect(JSON.stringify(capturedBody)).not.toContain('SecretSermonText');
    });

    it('replaces the summary for a GUID or over-long preacher-notes field key', async () => {
      for (const fieldKey of [PREACHER_NOTES_ATTRIBUTE_GUID, `${'a'.repeat(130)}PreacherNotes`]) {
        await v3SaveRunsheetWithHistory({
          channelId: 42,
          items: [],
          deletedItemIds: [],
          columns: [],
          changes: [{ itemId: null, fieldKey, beforeValue: 'x', afterValue: 'y' }],
          snapshotSummary: 'SecretSermonText',
        });
        expect(capturedBody.p_snapshot_summary).toBe('Preacher notes changed');
      }
    });

    it('drops a summary that quotes preacher-note text from the snapshot when notes were not edited', async () => {
      await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [],
        deletedItemIds: [],
        columns: [],
        changes: [{ itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' }],
        snapshot: { title: 'MNL Service', PreacherNotes: 'SecretSermonText about Advent' },
        snapshotSummary: 'Renamed; notes say SecretSermonText',
      });

      expect(capturedBody.p_snapshot_summary).toBeNull();
      expect(JSON.stringify(capturedBody)).not.toContain('SecretSermonText');
    });

    it('keeps a caller snapshotSummary when no restricted change is present', async () => {
      await v3SaveRunsheetWithHistory({
        channelId: 42,
        items: [],
        deletedItemIds: [],
        columns: [],
        changes: [{ itemId: 10, fieldKey: 'Title', beforeValue: 'A', afterValue: 'B' }],
        snapshotSummary: '  Renamed opening  ',
      });

      expect(capturedBody.p_snapshot_summary).toBe('Renamed opening');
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

  it('skips store write when changes is empty', async () => {
    process.env.RUNSHEET_V3_STORE_URL = 'https://store.test.invalid';
    process.env.RUNSHEET_V3_STORE_SERVICE_ROLE_KEY = 'service-role-secret';
    process.env.RUNSHEET_V3_STORE_TABLE_PREFIX = 'test_v3_';

    mockBulkSave.mockResolvedValue({
      success: true,
      results: [],
    });

    const result = await v3SaveRunsheetWithHistory({
      channelId: 42,
      items: [],
      deletedItemIds: [],
      columns: [],
      changes: [],
    });

    expect(result.success).toBe(true);
    expect(result.storeAvailable).toBe(true);
    expect(result.historyRecorded).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
