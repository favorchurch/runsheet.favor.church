'use server';

import { songFor } from '@/lib/v3/songs/library';
import type { SongAnswer } from '@/lib/v3/songs/types';
import { asViewer, isSongId, SONG_NOT_FOUND } from './internal/asViewer';
import { readSongItems } from './internal/songItems';

/** One song. An archived one opens for everyone who can open Runsheet. */
export async function readSong(songId: number): Promise<SongAnswer> {
  return asViewer('song', async ({ canEdit }) => {
    if (!isSongId(songId)) return SONG_NOT_FOUND;
    const song = songFor(await readSongItems(), songId, canEdit);
    return song ? { ok: true as const, canEdit, song } : SONG_NOT_FOUND;
  });
}
