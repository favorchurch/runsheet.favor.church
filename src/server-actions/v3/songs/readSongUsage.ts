'use server';

import { SONG_CHANNEL_ID, toSongPage } from '@/lib/v3/songs/library';
import type { SongHistoryAnswer, SongUsageAnswer } from '@/lib/v3/songs/types';
import { historyOf, summarise, usesFor } from '@/lib/v3/songs/usage';
import { asViewer, isSongId, SONG_NOT_FOUND } from './internal/asViewer';
import { readUsage } from './internal/usageReads';

/** How often and when each song was sung, for the whole list at once. */
export async function readSongUsage(): Promise<SongUsageAnswer> {
  return asViewer('usage', async (person) => {
    const { sources, viewer } = await readUsage(person);
    return { ok: true as const, usage: summarise(usesFor(sources, viewer)) };
  });
}

/** Where one song was sung and is coming. */
export async function readSongHistory(songId: number): Promise<SongHistoryAnswer> {
  return asViewer('history', async (person) => {
    if (!isSongId(songId)) return SONG_NOT_FOUND;
    const { sources, viewer } = await readUsage(person);
    const song = sources.rows.find((row) => row.Id === songId && row.ContentChannelId === SONG_CHANNEL_ID);
    if (!song) return SONG_NOT_FOUND;
    const uses = usesFor(sources, viewer, songId).get(songId) ?? [];
    return { ok: true as const, history: historyOf(uses, toSongPage(song).key) };
  });
}
