import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { runAsCaller, type CallerSession } from '@/auth0-hooks/server/callerSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { readRockObjectCache, writeRockObjectCache } from '@/server-actions/internal/rockObjectCache';
import { fetchAllRunsheetChannels } from './runsheetChannelList';

jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/internal/rockObjectCache', () => ({
  readRockObjectCache: jest.fn(),
  writeRockObjectCache: jest.fn(),
}));

const mockRockGet = jest.mocked(rockGet);
const caller = { personId: 1, personIds: [1] } as CallerSession;

describe('fetchAllRunsheetChannels with fresh reads', () => {
  const cache = new Map<string, unknown>();

  function seedChannels(rows: Array<{ Id: number; Name: string }>) {
    mockRockGet.mockResolvedValue(rows as any);
  }

  beforeEach(() => {
    jest.clearAllMocks();
    cache.clear();
    jest.mocked(readRockObjectCache).mockImplementation(async (url) =>
      cache.has(url) ? { hit: true, value: cache.get(url) } : { hit: false },
    );
    jest.mocked(writeRockObjectCache).mockImplementation(async (url, _method, _params, value) => {
      cache.set(url, value);
    });
  });

  it('returns the list Rock holds on a fresh read, and leaves the cached list as it was', async () => {
    seedChannels([{ Id: 2, Name: 'Old runsheet' }]);
    await expect(fetchAllRunsheetChannels()).resolves.toEqual([{ Id: 2, Name: 'Old runsheet' }]);

    seedChannels([{ Id: 2, Name: 'Renamed runsheet' }]);
    await expect(runAsCaller(caller, () => fetchAllRunsheetChannels(), { fresh: true })).resolves.toEqual([
      { Id: 2, Name: 'Renamed runsheet' },
    ]);
    expect(readRockObjectCache).toHaveBeenCalledTimes(1);
    expect(writeRockObjectCache).toHaveBeenCalledTimes(1);

    await expect(fetchAllRunsheetChannels()).resolves.toEqual([{ Id: 2, Name: 'Old runsheet' }]);
  });

  it('reads the list uncached on a fresh read', async () => {
    seedChannels([{ Id: 3, Name: 'Another runsheet' }]);
    await runAsCaller(caller, () => fetchAllRunsheetChannels(), { fresh: true });
    expect(mockRockGet).toHaveBeenCalledWith(
      '/ContentChannels',
      expect.objectContaining({ $orderby: 'Id desc', $top: 200 }),
      true,
    );
    expect(readRockObjectCache).not.toHaveBeenCalled();
    expect(writeRockObjectCache).not.toHaveBeenCalled();
  });
});
