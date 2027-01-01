'use server';

import { songsFor, toLibrarySong } from '@/lib/v3/songs/library';
import type { LibraryAnswer } from '@/lib/v3/songs/types';
import { asViewer } from './internal/asViewer';
import { readSongItems } from './internal/songItems';

/** Every song of the library, without lyrics. */
export async function readLibrary(): Promise<LibraryAnswer> {
  return asViewer('library', async ({ canEdit }) => ({
    ok: true as const,
    canEdit,
    songs: songsFor(await readSongItems(), canEdit).map(toLibrarySong),
  }));
}
