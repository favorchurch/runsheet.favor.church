import 'server-only';

import { hasGrowRole } from '@/lib/permissions';
import { SONG_CHANNEL_ID } from '@/lib/v3/songs/library';
import { SONG_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import type { UsageSources, UsageViewer } from '@/lib/v3/songs/usage';
import { RUNSHEET_CONTENT_CHANNEL_TYPE_ID } from '@/lib/v3/templates/model';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { rockGet } from '@/server-actions/internal/rockFetch';
import type { SongViewer } from './asViewer';

/** Rock's `ContentChannelItem` entity type, used to find item attributes. */
const CONTENT_CHANNEL_ITEM_ENTITY_TYPE_ID = 208;

/** A runsheet row, or a song of the library with its details. */
export type UsageRow = UsageSources['rows'][number] & { Content?: string | null };

const list = async <T>(path: string, params: Record<string, string>): Promise<T[]> =>
  (await rockGet(path, params, undefined, { mustBeList: true })) as T[];

/**
 * What the usage summary and one song's history are made of: four cached reads, however many songs,
 * rows and services there are, the same for every person. The songs come along with the rows so that
 * a history knows the original key without a fifth. A Grow session also reads the Grow schedules,
 * as the Services list does, to know which Grow services it may see.
 */
export async function readUsage({ session }: SongViewer): Promise<{ sources: Omit<UsageSources, 'rows'> & { rows: UsageRow[] }; viewer: UsageViewer }> {
  const fields = await list<{ Id: number; Key: string }>('/Attributes', {
    $filter:
      `EntityTypeId eq ${CONTENT_CHANNEL_ITEM_ENTITY_TYPE_ID} and EntityTypeQualifierColumn eq 'ContentChannelTypeId' ` +
      `and EntityTypeQualifierValue eq '${RUNSHEET_CONTENT_CHANNEL_TYPE_ID}' ` +
      `and (Key eq '${SONG_FIELD_KEY}' or Key eq '${TITLE_FIELD_KEY}' or Key eq '${SONG_KEYS_FIELD_KEY}')`,
    $select: 'Id,Key',
  });
  const songFieldId = fields.find((field) => field.Key === SONG_FIELD_KEY)?.Id;
  // Without it every song would read as never sung.
  if (!songFieldId) throw new Error(`Rock has no ${SONG_FIELD_KEY} attribute on runsheet rows`);
  const titleFieldId = fields.find((field) => field.Key === TITLE_FIELD_KEY)?.Id;
  const songKeysFieldId = fields.find((field) => field.Key === SONG_KEYS_FIELD_KEY)?.Id;
  const fieldFilter = [songFieldId, titleFieldId, songKeysFieldId].filter(Boolean).map((id) => `AttributeId eq ${id}`).join(' or ');

  const [values, rows, channels, growSchedules] = await Promise.all([
    list<UsageSources['values'][number]>('/AttributeValues', {
      $filter: `(${fieldFilter}) and Value ne ''`,
      $select: 'AttributeId,EntityId,Value',
    }),
    list<UsageRow>('/ContentChannelItems', {
      $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID} or ContentChannelId eq ${SONG_CHANNEL_ID}`,
      $select: 'Id,ContentChannelId,Order,Title,Content',
    }),
    list<UsageSources['channels'][number]>('/ContentChannels', {
      $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID}`,
      $select: 'Id,Name,Guid,ForeignId',
    }),
    hasGrowRole(session) ? fetchGrowSchedules() : Promise.resolve([]),
  ]);

  return {
    sources: { channels, rows, values, songFieldId, titleFieldId, songKeysFieldId },
    viewer: { session, growSchedules, now: new Date() },
  };
}
