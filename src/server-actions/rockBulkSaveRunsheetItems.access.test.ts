import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockDelete, rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from './rockBulkSaveRunsheetItems';
import { SIGNED_OUT_SAVE_MESSAGE } from '@/lib/signedOut';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({
  getRockSession: jest.fn(),
}));

jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockDelete: jest.fn(),
  rockGet: jest.fn(),
  rockPatch: jest.fn(),
  rockPost: jest.fn(),
}));

const mockGetRockSession = jest.mocked(getRockSession);
const mockRockGet = jest.mocked(rockGet);
const mockRockPost = jest.mocked(rockPost);
const mockRockPatch = jest.mocked(rockPatch);
const mockRockDelete = jest.mocked(rockDelete);

function session(campus: 'MNL' | 'BNE', editor: boolean) {
  return {
    rolesMap: editor ? { editor: ['7001'], viewer: ['7001'] } : { viewer: ['7001'] },
    access: { runsheetCampuses: [campus], runsheetEditCampuses: editor ? [campus] : [] },
  } as any;
}

function expectNoRockWrites() {
  expect(mockRockPost).not.toHaveBeenCalled();
  expect(mockRockPatch).not.toHaveBeenCalled();
  expect(mockRockDelete).not.toHaveBeenCalled();
}

const existingItem = {
  id: 7,
  title: 'Existing segment',
  order: 1,
  duration: 1,
  attributeValues: {},
};

const newItem = {
  id: 'new-segment',
  isNew: true,
  title: 'New segment',
  order: 2,
  duration: 1,
  attributeValues: {},
};

/**
 * `items` are the channel's own rows; `foreignItems` exist in Rock under
 * another channel. Any other id is treated as deleted from Rock.
 */
function channelReads(
  channelName: string,
  items: Array<{ Id: number }> = [{ Id: 7 }],
  foreignItems: Array<{ Id: number }> = [],
  attributes: Array<{ Id: number; Key: string; Name: string; FieldTypeId: number }> = [],
) {
  return async (url: string, params?: any) => {
    if (url.startsWith('/ContentChannels/')) {
      return { Name: channelName, ContentChannelTypeId: 13, ItemsManuallyOrdered: false };
    }
    if (url === '/ContentChannelItems') {
      const filter = String(params?.$filter || '');
      if (filter.startsWith('ContentChannelId eq')) return items;
      return [...items, ...foreignItems].filter((item) => new RegExp(`\\bId eq ${item.Id}\\b`).test(filter));
    }
    if (url === '/Attributes') {
      return attributes;
    }
    return [];
  };
}

describe('rockBulkSaveRunsheetItems access ordering', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRockGet.mockResolvedValue([]);
    mockRockPost.mockResolvedValue(123);
    mockRockPatch.mockResolvedValue(null);
    mockRockDelete.mockResolvedValue(null);
  });

  it.each([
    ['viewer', session('MNL', false), 'MNL Service // August 16, 2026 // 10AM'],
    ['cross-campus editor', session('MNL', true), 'BNE Service // August 16, 2026 // 10AM'],
  ])('rejects a %s before any Rock write', async (_label, principal, channelName) => {
    mockGetRockSession.mockResolvedValue(principal);
    mockRockGet.mockImplementation(channelReads(channelName));

    const result = await rockBulkSaveRunsheetItems(42, [existingItem, newItem], [7], [], 'subtitle', '10AM');

    expect(result.success).toBe(false);
    expectNoRockWrites();
  });

  it('refuses a read-lane caller before reading or writing items, also for an empty save', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(channelReads('MNL Service // August 16, 2026 // 10AM'));

    const result = await runAsCaller({ personId: 1, personIds: [1] } as CallerSession, () =>
      rockBulkSaveRunsheetItems(42, [], []),
    );

    expect(result).toEqual({ success: false, error: 'Rock writes are not available on this path.' });
    const urls = mockRockGet.mock.calls.map(([url]) => url);
    expect(urls).not.toContain('/ContentChannelItems');
    expect(urls).not.toContain('/Attributes');
    expectNoRockWrites();
  });

  it('refuses a read-lane caller before reading or writing a save of one item', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(channelReads('MNL Service // August 16, 2026 // 10AM'));

    const result = await runAsCaller({ personId: 1, personIds: [1] } as CallerSession, () =>
      rockBulkSaveRunsheetItems(42, [existingItem], []),
    );

    expect(result).toEqual({ success: false, error: 'Rock writes are not available on this path.' });
    const urls = mockRockGet.mock.calls.map(([url]) => url);
    expect(urls).not.toContain('/ContentChannelItems');
    expectNoRockWrites();
  });

  it('refuses a signed-out save with a plain 403 instead of a server error', async () => {
    mockGetRockSession.mockRejectedValue(new Error('FORBIDDEN'));

    const result = await rockBulkSaveRunsheetItems(42, [existingItem], []);

    expect(result).toEqual({ success: false, status: 403, error: SIGNED_OUT_SAVE_MESSAGE });
    expectNoRockWrites();
  });

  it('fails closed when channel lookup keeps throwing before any Rock write', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    let channelLookups = 0;
    mockRockGet.mockImplementation(async (url) => {
      if (url.startsWith('/ContentChannels/')) {
        channelLookups += 1;
        if (channelLookups <= 2) throw new Error('Rock lookup failed');
        return { Name: 'MNL Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13 };
      }
      if (url === '/ContentChannelItems') return [];
      return [];
    });

    const result = await rockBulkSaveRunsheetItems(42, [newItem], []);

    expect(result.success).toBe(false);
    expectNoRockWrites();
  });

  it('accepts an editor on the channel campus after resolving the channel', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(channelReads('MNL Service // August 16, 2026 // 10AM'));

    const result = await rockBulkSaveRunsheetItems(42, [existingItem, newItem], [7], [], 'subtitle', '10AM');

    expect(result.success).toBe(true);
    expect(mockRockPatch).toHaveBeenCalledWith('/ContentChannels/42', { ItemsManuallyOrdered: true });
  });

  it('accepts a client-side string deletion id while deleting legitimate numeric rows', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(channelReads('MNL Service // August 16, 2026 // 10AM'));

    const result = await rockBulkSaveRunsheetItems(42, [existingItem], [7, 'new-segment']);

    expect(result.success).toBe(true);
    expect(mockRockDelete).toHaveBeenCalledTimes(1);
    expect(mockRockDelete).toHaveBeenCalledWith('/ContentChannelItems/7');
  });

  it('rejects item ids from another channel before any Rock write', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(channelReads('MNL Service // August 16, 2026 // 10AM', [{ Id: 8 }], [{ Id: 7 }]));

    const result = await rockBulkSaveRunsheetItems(42, [existingItem], [8]);

    expect(result.success).toBe(false);
    expectNoRockWrites();
  });

  it('rejects a foreign deleted item id without calling rockDelete', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(channelReads('MNL Service // August 16, 2026 // 10AM', [{ Id: 7 }], [{ Id: 8 }]));

    const result = await rockBulkSaveRunsheetItems(42, [existingItem], [8]);

    expect(result.success).toBe(false);
    expect(mockRockDelete).not.toHaveBeenCalled();
    expectNoRockWrites();
  });

  it('skips a deleted item id that is already gone from Rock', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(channelReads('MNL Service // August 16, 2026 // 10AM', [{ Id: 7 }]));

    const result = await rockBulkSaveRunsheetItems(42, [existingItem], [8]);

    expect(result.success).toBe(true);
    expect(mockRockDelete).not.toHaveBeenCalled();
  });

  it('recreates a row that was deleted from Rock but is still in the client', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(channelReads('MNL Service // August 16, 2026 // 10AM', []));

    const result = await rockBulkSaveRunsheetItems(42, [{ ...existingItem, changedKeys: ['order'] }], []);

    expect(result).toEqual({ success: true, results: [{ clientId: 7, rockId: 123, ok: true }] });
    expect(mockRockPost).toHaveBeenCalledWith(
      '/ContentChannelItems',
      expect.objectContaining({ ContentChannelId: 42, Title: 'Existing segment' }),
    );
    expect(mockRockPatch).not.toHaveBeenCalledWith('/ContentChannelItems/7', expect.anything());
    // Recreated rows take the full write path, not the partial changedKeys one.
    expect(mockRockPost).toHaveBeenCalledWith('/AttributeValues', { AttributeId: 8432, EntityId: 123, Value: '1' });
  });

  it('rejects a forged string channel id before treating it as a title or reading Rock', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));

    const result = await rockBulkSaveRunsheetItems(
      'MNL Service // August 16, 2026 // 10AM' as unknown as number,
      [],
      [],
    );

    expect(result).toEqual({ success: false, error: 'Invalid runsheet.' });
    expect(mockGetRockSession).not.toHaveBeenCalled();
    expect(mockRockGet).not.toHaveBeenCalled();
    expectNoRockWrites();
  });

  it('patches ChannelUrl when columnMetadata is provided', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(channelReads('MNL Service // August 16, 2026 // 10AM'));

    const columnMetadata = {
      order: ['PLATFORM', 'DESCRIPTION', 'AUDIO'],
      widths: { PLATFORM: 120, DESCRIPTION: 180 },
    };

    const result = await rockBulkSaveRunsheetItems(
      42,
      [existingItem],
      [],
      [],
      undefined,
      undefined,
      columnMetadata,
    );

    expect(result.success).toBe(true);
    expect(mockRockPatch).toHaveBeenCalledWith('/ContentChannels/42', {
      ChannelUrl: JSON.stringify(columnMetadata),
    });
  });

  it('does not patch ChannelUrl when columnMetadata is undefined', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(channelReads('MNL Service // August 16, 2026 // 10AM'));

    const result = await rockBulkSaveRunsheetItems(
      42,
      [existingItem],
      [],
      [],
      undefined,
      undefined,
      undefined,
    );

    expect(result.success).toBe(true);
    expect(mockRockPatch).not.toHaveBeenCalledWith(
      '/ContentChannels/42',
      expect.objectContaining({ ChannelUrl: expect.anything() }),
    );
  });

  it('drops forged or foreign attribute columns and only writes legitimate channel attributes', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    const channelAttributes = [
      { Id: 501, Key: 'LEAD', Name: 'Worship Leader', FieldTypeId: 1 },
      { Id: 502, Key: 'NOTES', Name: 'Notes', FieldTypeId: 1 },
    ];
    mockRockGet.mockImplementation(
      channelReads('MNL Service // August 16, 2026 // 10AM', [{ Id: 7 }], [], channelAttributes),
    );

    const clientColumns = [
      { id: 1, key: 'FORGED', name: 'Forged Attribute' },
      { id: 999, key: 'FOREIGN', name: 'Foreign Attribute' },
      { id: 501, key: 'LEAD_CLIENT_ALIAS', name: 'Worship Leader' },
    ];

    const itemToSave = {
      id: 7,
      title: 'Existing segment',
      order: 1,
      duration: 1,
      attributeValues: {
        LEAD: 'Pastor John',
        LEAD_CLIENT_ALIAS: 'Forged Value',
        FORGED: 'Malicious Value',
        FOREIGN: 'Foreign Value',
      },
    };

    const result = await rockBulkSaveRunsheetItems(
      42,
      [itemToSave],
      [],
      clientColumns,
    );

    expect(result.success).toBe(true);

    // Verify AttributeValues writes
    const attributeValuePosts = mockRockPost.mock.calls.filter(([url]) => url === '/AttributeValues');
    const attributeValuePatches = mockRockPatch.mock.calls.filter(([url]) => url.startsWith('/AttributeValues'));

    // Assert no write targeted forged AttributeId 1 or foreign AttributeId 999
    const allAttributeValueWrites = [
      ...attributeValuePosts.map(([, payload]) => payload),
      ...attributeValuePatches.map(([, payload]) => payload),
    ];

    for (const write of allAttributeValueWrites) {
      expect(write.AttributeId).not.toBe(1);
      expect(write.AttributeId).not.toBe(999);
    }

    // Verify that legitimate column (AttributeId 501) was written using the server key 'LEAD'
    expect(mockRockPost).toHaveBeenCalledWith('/AttributeValues', {
      AttributeId: 501,
      EntityId: 7,
      Value: 'Pastor John',
    });
  });

  it('writes no attribute values when columns is an explicit empty array', async () => {
    mockGetRockSession.mockResolvedValue(session('MNL', true));
    mockRockGet.mockImplementation(
      channelReads('MNL Service // August 16, 2026 // 10AM', [{ Id: 7 }], [], [
        { Id: 501, Key: 'LEAD', Name: 'Worship Leader', FieldTypeId: 1 },
      ]),
    );

    const result = await rockBulkSaveRunsheetItems(
      42,
      [{ id: 7, title: 'Existing segment', order: 1, duration: 1, attributeValues: { LEAD: 'Pastor John' } }],
      [],
      [],
    );

    expect(result.success).toBe(true);
    const attributeValueWrites = [...mockRockPost.mock.calls, ...mockRockPatch.mock.calls].filter(
      ([url, payload]) => url.startsWith('/AttributeValues') && payload?.AttributeId === 501,
    );
    expect(attributeValueWrites).toHaveLength(0);
  });
});
