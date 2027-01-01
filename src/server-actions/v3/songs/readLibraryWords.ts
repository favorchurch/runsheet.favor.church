'use server';

import { songsFor, wordsById } from '@/lib/v3/songs/library';
import type { LibraryWordsAnswer } from '@/lib/v3/songs/types';
import { asViewer } from './internal/asViewer';
import { readSongItems } from './internal/songItems';

/** The words of the lyrics, for Find. Asked for apart from the list, so the list does not wait. */
export async function readLibraryWords(): Promise<LibraryWordsAnswer> {
  return asViewer('library words', async ({ canEdit }) => ({
    ok: true as const,
    words: wordsById(songsFor(await readSongItems(), canEdit)),
  }));
}
