import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockDelete, rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { invalidatePlanCache } from '@/server-actions/v3/internal/planCache';
import { rockBulkSaveRunsheetItems } from './rockBulkSaveRunsheetItems';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockDelete: jest.fn(),
  rockGet: jest.fn(),
  rockPatch: jest.fn(),
  rockPost: jest.fn(),
}));
jest.mock('@/server-actions/v3/internal/planCache', () => ({ invalidatePlanCache: jest.fn() }));

const CHANNEL = 42;
const editor = { rolesMap: { editor: ['7001'], viewer: ['7001'] }, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: ['MNL'] } } as any;

const row = (id: number, extra: Record<string, unknown> = {}) => ({ id, title: `Segment ${id}`, order: id, duration: 1, attributeValues: {}, ...extra }) as any;
const newRow = { id: 'new-1', isNew: true, title: 'New', order: 9, duration: 1, attributeValues: {} } as any;

/** Channel 42 holds items 7 and 8. `ordered` is Rock's ItemsManuallyOrdered flag (false triggers a self-heal write). */
function readsFor(ordered: boolean) {
  return async (url: string, params?: any) => {
    if (url.startsWith('/ContentChannels/')) return { Name: 'MNL Service // August 16, 2026 // 10AM', ContentChannelTypeId: 13, ItemsManuallyOrdered: ordered };
    if (url === '/ContentChannelItems') {
      return String(params?.$filter || '').startsWith('ContentChannelId eq') ? [{ Id: 7 }, { Id: 8 }] : [];
    }
    return [];
  };
}

describe('rockBulkSaveRunsheetItems shared plan invalidation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getRockSession).mockResolvedValue(editor);
    jest.mocked(rockGet).mockImplementation(readsFor(true));
    jest.mocked(rockPost).mockResolvedValue(123);
    jest.mocked(rockPatch).mockResolvedValue(null);
    jest.mocked(rockDelete).mockResolvedValue(null);
  });

  it('invalidates the channel once after a full write of many rows', async () => {
    const result = await rockBulkSaveRunsheetItems(CHANNEL, [row(7), row(8), newRow], [], [], 'subtitle', '10AM');

    expect(result.success).toBe(true);
    expect(invalidatePlanCache).toHaveBeenCalledTimes(1);
    expect(invalidatePlanCache).toHaveBeenCalledWith(CHANNEL);
  });

  it('invalidates after a delete-only save', async () => {
    await rockBulkSaveRunsheetItems(CHANNEL, [], [7]);

    expect(rockDelete).toHaveBeenCalledTimes(1);
    expect(invalidatePlanCache).toHaveBeenCalledTimes(1);
  });

  it('invalidates once after a partly failed save', async () => {
    jest.mocked(rockPatch).mockImplementation(async (url: string) => {
      if (url === '/ContentChannelItems/7') throw new Error('Rock refused');
      return null;
    });

    const result = await rockBulkSaveRunsheetItems(CHANNEL, [row(7), row(8)], []);

    expect(result.success).toBe(false);
    expect(result.results?.map((r) => r.ok)).toEqual([false, true]);
    expect(invalidatePlanCache).toHaveBeenCalledTimes(1);
    expect(invalidatePlanCache).toHaveBeenCalledWith(CHANNEL);
  });

  it('invalidates when a write was sent but the save then threw', async () => {
    jest.mocked(rockGet).mockImplementation(readsFor(false));
    jest.mocked(rockPatch).mockResolvedValueOnce(null); // ItemsManuallyOrdered self-heal lands
    jest.mocked(rockPatch).mockRejectedValueOnce(new Error('timeout')); // subtitle write fails

    const result = await rockBulkSaveRunsheetItems(CHANNEL, [row(7)], [], [], 'subtitle');

    expect(result).toEqual({ success: false, error: 'Failed to save changes to Rock' });
    expect(invalidatePlanCache).toHaveBeenCalledTimes(1);
  });

  it('does not invalidate when nothing was written', async () => {
    const result = await rockBulkSaveRunsheetItems(CHANNEL, [], []);

    expect(result.success).toBe(true);
    expect(rockPatch).not.toHaveBeenCalled();
    expect(rockPost).not.toHaveBeenCalled();
    expect(rockDelete).not.toHaveBeenCalled();
    expect(invalidatePlanCache).not.toHaveBeenCalled();
  });

  it('does not invalidate when a row is rejected before any write', async () => {
    jest.mocked(rockGet).mockImplementation(async (url: string, params?: any) => {
      if (url === '/ContentChannelItems') {
        const filter = String(params?.$filter || '');
        return filter.startsWith('ContentChannelId eq') ? [{ Id: 7 }] : [{ Id: 99 }];
      }
      return readsFor(false)(url, params);
    });

    const result = await rockBulkSaveRunsheetItems(CHANNEL, [row(99)], []);

    expect(result.success).toBe(false);
    expect(invalidatePlanCache).not.toHaveBeenCalled();
  });

  it('does not invalidate when access is denied or the channel id is invalid', async () => {
    jest.mocked(getRockSession).mockResolvedValue({ rolesMap: { viewer: ['7001'] }, access: { runsheetCampuses: ['MNL'], runsheetEditCampuses: [] } } as any);
    const denied = await rockBulkSaveRunsheetItems(CHANNEL, [row(7)], [7]);
    const invalid = await rockBulkSaveRunsheetItems(-1, [row(7)], []);

    expect(denied.success).toBe(false);
    expect(invalid.success).toBe(false);
    expect(invalidatePlanCache).not.toHaveBeenCalled();
  });
});
