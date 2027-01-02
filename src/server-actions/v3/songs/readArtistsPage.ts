'use server';

import { asArtistsQuery, pageOfArtists } from '@/lib/v3/songs/query';
import type { ArtistsPageAnswer, ArtistsQuery } from '@/lib/v3/songs/types';
import { asViewer, logFailure } from './internal/asViewer';
import { readSharedLibrary, readSharedUsage } from './internal/sharedSongs';

/**
 * One page of the library's artists, from the same shared list and the same shared usage as the songs: it reads
 * nothing of Rock that the songs do not. Without the usage the list still comes.
 */
export async function readArtistsPage(query?: ArtistsQuery): Promise<ArtistsPageAnswer> {
  return asViewer<ArtistsPageAnswer>('artists page', async (person) => {
    const [library, usage] = await Promise.all([
      readSharedLibrary(),
      readSharedUsage(person).catch((error) => {
        logFailure('artists page usage', error);
        return undefined;
      }),
    ]);
    return { ok: true, ...pageOfArtists(library, asArtistsQuery(query), usage), ...(usage ? {} : { usageFailed: true as const }) };
  });
}
