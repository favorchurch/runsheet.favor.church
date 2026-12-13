import 'server-only';

import type { ServicePlan } from '@/lib/v3/plan/types';
import { rockGetSongDetails } from '@/server-actions/rockGetSongDetails';
import type { WorkspaceSong } from './types';

/**
 * Song title, key and BPM for each activity that has a song, read once per song. A song Rock cannot
 * return is left out; the activity still shows.
 */
export async function loadWorkspaceSongs(plan: Pick<ServicePlan, 'activities'>): Promise<Record<number, WorkspaceSong[]>> {
  const ids = [...new Set(plan.activities.map((a) => a.songItemId).filter((id): id is number => id !== null))];
  const found = new Map<number, WorkspaceSong>();
  await Promise.all(
    ids.map(async (songId) => {
      try {
        const result = await rockGetSongDetails({ songId });
        if (result.success && result.song) {
          const song = result.song;
          found.set(songId, { id: songId, title: song.cleanTitle || song.title, key: song.key, bpm: song.bpm });
        }
      } catch {
        // Leave this song out.
      }
    }),
  );
  const songs: Record<number, WorkspaceSong[]> = {};
  for (const activity of plan.activities) {
    const song = activity.songItemId === null ? undefined : found.get(activity.songItemId);
    if (song) songs[activity.id] = [song];
  }
  return songs;
}
