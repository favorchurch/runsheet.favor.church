jest.mock('server-only', () => ({}));
jest.mock('@/server-actions/rockGetSongDetails', () => ({
  rockGetSongDetails: jest.fn(),
}));

import type { PlanActivity } from '@/lib/v3/plan/types';
import { rockGetSongDetails } from '@/server-actions/rockGetSongDetails';
import { loadWorkspaceSongs } from '../loadSongs';

const mockGetSong = rockGetSongDetails as jest.Mock;

function activity(id: number, songItemId: number | null): PlanActivity {
  return {
    id,
    order: id,
    title: `Act ${id}`,
    titleText: `Act ${id}`,
    durationMinutes: 5,
    plannedStartMinutes: 0,
    plannedEndMinutes: 5,
    songItemId,
    detail: '',
    people: [],
    teamNotes: [],
    fields: {},
  };
}

beforeEach(() => {
  mockGetSong.mockReset();
});

describe('loadWorkspaceSongs', () => {
  it('deduplicates shared song ids and prefers cleanTitle over title', async () => {
    mockGetSong.mockImplementation(async ({ songId }: { songId: number }) => {
      if (songId === 101) {
        return { success: true, song: { title: '01 Morning Mercies', cleanTitle: 'Morning Mercies', key: 'G', bpm: '128' } };
      }
      return { success: true, song: { title: 'Steadfast', cleanTitle: '', key: 'D', bpm: '72' } };
    });

    const songs = await loadWorkspaceSongs({
      activities: [activity(1, 101), activity(2, null), activity(3, 101), activity(4, 202)],
    });

    expect(mockGetSong).toHaveBeenCalledTimes(2);
    expect(mockGetSong).toHaveBeenCalledWith({ songId: 101 });
    expect(mockGetSong).toHaveBeenCalledWith({ songId: 202 });
    expect(songs).toEqual({
      1: [{ id: 101, title: 'Morning Mercies', key: 'G', bpm: '128' }],
      3: [{ id: 101, title: 'Morning Mercies', key: 'G', bpm: '128' }],
      4: [{ id: 202, title: 'Steadfast', key: 'D', bpm: '72' }],
    });
  });

  it('omits failed, null, or rejected song lookups while keeping successful ones', async () => {
    mockGetSong.mockImplementation(async ({ songId }: { songId: number }) => {
      if (songId === 10) return { success: false, error: 'not found' };
      if (songId === 20) return { success: true, song: null };
      if (songId === 30) throw new Error('network');
      return { success: true, song: { title: 'Alive in Us', cleanTitle: 'Alive in Us', key: 'A', bpm: '132' } };
    });

    const songs = await loadWorkspaceSongs({
      activities: [activity(1, 10), activity(2, 20), activity(3, 30), activity(4, 40)],
    });

    expect(songs).toEqual({
      4: [{ id: 40, title: 'Alive in Us', key: 'A', bpm: '132' }],
    });
  });
});
