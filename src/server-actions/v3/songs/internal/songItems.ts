import 'server-only';

import { SONG_CHANNEL_ID, type RockSongItem } from '@/lib/v3/songs/library';
import { rockGet, rockGetPublic } from '@/server-actions/internal/rockFetch';

const SONG_FIELDS = 'Id,Title,Content,Status,CreatedDateTime,ModifiedDateTime';

/** One item straight from Rock, never from a cache, for what is about to be edited. */
export async function readSongItemNow($filter: string): Promise<(RockSongItem & { ContentChannelId?: number }) | undefined> {
  const rows = (await rockGet(
    '/ContentChannelItems',
    // Through the list: the app's Rock key is not granted `ContentChannelItems/{id}`.
    { $filter, $select: `${SONG_FIELDS},ContentChannelId`, $top: 1 },
    true,
    { mustBeList: true },
  )) as Array<RockSongItem & { ContentChannelId?: number }>;
  return rows[0];
}

const LIBRARY = { $filter: `ContentChannelId eq ${SONG_CHANNEL_ID}`, $select: SONG_FIELDS, $orderby: 'Title asc' };

/** The whole library in one cached read, shared by the list, the lyrics and one song. */
export async function readSongItems(): Promise<RockSongItem[]> {
  return (await rockGet('/ContentChannelItems', LIBRARY, undefined, { mustBeList: true })) as RockSongItem[];
}

/**
 * The same read straight from Rock, for the shared list (sharedSongs.ts): no cache of Rock answers is read or
 * written. It takes no session, since a cached function may not read one: call it only after access is decided.
 */
export async function readSongItemsDirect(): Promise<RockSongItem[]> {
  return (await rockGetPublic('/ContentChannelItems', LIBRARY, true, { mustBeList: true })) as RockSongItem[];
}
