'use server';

import { asArtistsQuery, pageOfArtists } from '@/lib/v3/songs/query';
import type { ArtistsPageAnswer, ArtistsQuery } from '@/lib/v3/songs/types';
import { asViewer } from './internal/asViewer';
import { readSharedLibrary } from './internal/sharedSongs';

/** One page of the library's artists, from the same shared list as the songs: it reads nothing more of Rock. */
export async function readArtistsPage(query?: ArtistsQuery): Promise<ArtistsPageAnswer> {
  return asViewer<ArtistsPageAnswer>('artists page', async () => ({ ok: true, ...pageOfArtists(await readSharedLibrary(), asArtistsQuery(query)) }));
}
