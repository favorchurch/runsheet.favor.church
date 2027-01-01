import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { rockSearchSongs } from '@/server-actions/rockSearchSongs';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockGet: jest.fn() }));
jest.mock('@/server-actions/runsheetAuthorization', () => ({ assertRunsheetViewAccess: jest.fn() }));

const mockSession = jest.mocked(getRockSession);
const mockRockGet = jest.mocked(rockGet);
const mockAccess = jest.mocked(assertRunsheetViewAccess);

beforeEach(() => {
  jest.clearAllMocks();
  mockSession.mockResolvedValue({ personId: 1 } as never);
  mockAccess.mockReturnValue({ allowed: true } as never);
});

describe('rockSearchSongs library key', () => {
  it('requests Content in the same list read with mustBeList and returns each song key', async () => {
    mockRockGet.mockResolvedValue([
      {
        Id: 101,
        Title: 'Paper Lantern Road (Live)',
        Content: '**Key:** Ab\n**BPM:** 120\n---\n## Verse 1\nMade up lyrics',
      },
      {
        Id: 102,
        Title: 'Quiet Orchard Hymn',
        Content: '**BPM:** 68\n---\n## Chorus\nNo key set',
      },
      {
        Id: 103,
        Title: 'Cedar Field Morning',
        Content: '**Original Key:** G\n---\n## Verse 1\nUses Original Key label',
      },
      {
        Id: 104,
        Title: 'Lantern Tide',
        Content: null,
      },
      {
        Id: 105,
        Title: 'Paper Lantern Road',
        Content: '**Key:** C\n---\n## Verse 1\nDuplicate clean title',
      },
    ]);

    const result = await rockSearchSongs('Lantern');

    expect(mockRockGet).toHaveBeenCalledTimes(1);
    expect(mockRockGet).toHaveBeenCalledWith(
      '/ContentChannelItems',
      expect.objectContaining({
        $select: 'Id,Title,Content',
        $filter: "ContentChannelId eq 18 and substringof('Lantern', Title)",
      }),
      undefined,
      { mustBeList: true },
    );
    expect(result).toEqual({
      success: true,
      songs: [
        { id: 101, rawTitle: 'Paper Lantern Road (Live)', cleanTitle: 'Paper Lantern Road', key: 'Ab' },
        { id: 102, rawTitle: 'Quiet Orchard Hymn', cleanTitle: 'Quiet Orchard Hymn' },
        { id: 103, rawTitle: 'Cedar Field Morning', cleanTitle: 'Cedar Field Morning', key: 'G' },
        { id: 104, rawTitle: 'Lantern Tide', cleanTitle: 'Lantern Tide' },
      ],
    });
    expect(result.songs[1]).not.toHaveProperty('key');
    expect(result.songs[3]).not.toHaveProperty('key');
  });

  it('returns an error when there is no session or access is denied without calling Rock', async () => {
    mockSession.mockResolvedValueOnce(null as never);
    mockAccess.mockReturnValueOnce({ allowed: false, error: 'Sign in required.' } as never);
    await expect(rockSearchSongs('Orchard')).resolves.toEqual({ success: false, songs: [], error: 'Sign in required.' });

    mockAccess.mockReturnValueOnce({ allowed: false, error: 'Denied' } as never);
    await expect(rockSearchSongs('Orchard')).resolves.toEqual({ success: false, songs: [], error: 'Denied' });
    expect(mockRockGet).not.toHaveBeenCalled();
  });
});
