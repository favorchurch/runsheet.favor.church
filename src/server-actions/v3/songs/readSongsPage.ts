'use server';

import { asSongsQuery, pageOfSongs, usageOfSongs } from '@/lib/v3/songs/query';
import type { SongsPageAnswer, SongsQuery } from '@/lib/v3/songs/types';
import { asViewer, logFailure } from './internal/asViewer';
import { readSharedLibrary, readSharedUsage } from './internal/sharedSongs';

/** One page of the library, from the shared list. Only a sort by usage waits for the usage. */
export async function readSongsPage(query?: SongsQuery): Promise<SongsPageAnswer> {
  return asViewer<SongsPageAnswer>('songs page', async (person) => {
    const asked = asSongsQuery(query);
    const bySung = asked.sort === 'last' || asked.sort === 'most';
    const [library, usage] = await Promise.all([
      readSharedLibrary(),
      bySung
        ? readSharedUsage(person).catch((error) => {
            logFailure('songs page usage', error);
            return undefined;
          })
        : undefined,
    ]);
    const page = pageOfSongs(library, asked, person.canEdit, usage);
    const numbers = !bySung ? {} : usage ? { usage: usageOfSongs(usage, page.songs.map((song) => song.id)) } : { usageFailed: true as const };
    return { ok: true, canEdit: person.canEdit, ...page, ...numbers };
  });
}
