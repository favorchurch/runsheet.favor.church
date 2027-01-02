'use server';

import { twinOf } from '@/lib/v3/songs/query';
import type { SongTitleAnswer } from '@/lib/v3/songs/types';
import { asViewer, SONG_EDIT_DENIED } from './internal/asViewer';
import { readSharedLibrary } from './internal/sharedSongs';

/** Whether a title is in the library already, for the form of a new song. Archived songs do not count. */
export async function checkSongTitle(title: string): Promise<SongTitleAnswer> {
  return asViewer<SongTitleAnswer>('title check', async ({ canEdit }) => {
    if (!canEdit) return SONG_EDIT_DENIED;
    const twin = twinOf((await readSharedLibrary()).songs, title);
    return twin ? { ok: true, twin } : { ok: true };
  });
}
