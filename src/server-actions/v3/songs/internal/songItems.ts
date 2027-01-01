import 'server-only';

import { SONG_CHANNEL_ID, type RockSongItem } from '@/lib/v3/songs/library';
import { rockGet } from '@/server-actions/internal/rockFetch';

/** The whole library in one cached read, shared by the list, the lyrics and one song. */
export async function readSongItems(): Promise<RockSongItem[]> {
  return (await rockGet(
    '/ContentChannelItems',
    {
      $filter: `ContentChannelId eq ${SONG_CHANNEL_ID}`,
      $select: 'Id,Title,Content,Status,CreatedDateTime,ModifiedDateTime',
      $orderby: 'Title asc',
    },
    undefined,
    { mustBeList: true },
  )) as RockSongItem[];
}
