'use server';

import { editableSong } from '@/lib/v3/songs/edit';
import { APPROVED_STATUS, SONG_CHANNEL_ID } from '@/lib/v3/songs/library';
import type { SongFormAnswer } from '@/lib/v3/songs/types';
import { asViewer, isSongId, SONG_EDIT_DENIED, SONG_NOT_FOUND } from './internal/asViewer';
import { readSongItemNow } from './internal/songItems';

/** What the edit form of a song starts with, for an editor. Read straight from Rock: a save is compared with it. */
export async function readSongForm(songId: number): Promise<SongFormAnswer> {
  return asViewer<SongFormAnswer>('song form', async ({ canEdit }) => {
    if (!canEdit) return SONG_EDIT_DENIED;
    if (!isSongId(songId)) return SONG_NOT_FOUND;
    const item = await readSongItemNow(`Id eq ${songId}`);
    if (item?.ContentChannelId !== SONG_CHANNEL_ID) return SONG_NOT_FOUND;
    const archived = Number(item.Status) !== APPROVED_STATUS;
    return { ok: true, form: editableSong(item), ...(archived ? { archived } : {}) };
  });
}
