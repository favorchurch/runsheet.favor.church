/** The backfill's Rock reads, shared by the dry run and the write run. Relative imports only (ts-node). */
import { RUNSHEET_CONTENT_CHANNEL_TYPE_ID } from '../../templates/model';
import type { TemplateRock } from '../../templates/rock';

export const SONG_LIBRARY_CHANNEL_ID = 18;
const PAGE = 200;
const PAGE_LIMIT = 200;
/** The app reads no runsheet past this many rows either (MAX_DRAFT_ORDER). */
const ROWS_LIMIT = 5000;

export interface Channel {
  Id: number;
  Name: string;
  ForeignId?: number | string | null;
}

export interface Item {
  Id: number;
  ContentChannelId?: number;
  Title?: string | null;
  Order?: number | null;
  AttributeValues?: Record<string, { Value?: string | null } | null | undefined> | null;
}

/** The stored attribute values of a row, by key. */
export const itemValues = (item: Item): Record<string, string> =>
  Object.fromEntries(Object.entries(item.AttributeValues ?? {}).map(([key, entry]) => [key, entry?.Value ?? '']));

/** Every row of a list, by Id. An answer that is not a list is an error, never an empty list. */
export async function readAll<T extends { Id: number }>(
  rock: TemplateRock,
  path: string,
  filter: string,
  params: Record<string, string>,
): Promise<T[]> {
  const found = new Map<number, T>();
  let after = 0;
  for (let page = 0; page < PAGE_LIMIT; page++) {
    const rows = await rock.get(path, { $filter: `${filter} and Id gt ${after}`, ...params, $orderby: 'Id asc', $top: PAGE });
    if (!Array.isArray(rows)) throw new Error(`Rock did not return a list from ${path}.`);
    for (const row of rows as T[]) found.set(row.Id, row);
    if (rows.length < PAGE) return Array.from(found.values());
    after = (rows[rows.length - 1] as T).Id;
  }
  throw new Error(`${path} has more rows than this script reads.`);
}

/** Every activity of one runsheet, whole. */
export async function readItems(rock: TemplateRock, channelId: number): Promise<Item[]> {
  const rows = await rock.get('/ContentChannelItems', {
    $filter: `ContentChannelId eq ${channelId}`,
    $orderby: 'Order asc',
    $top: ROWS_LIMIT,
    loadAttributes: 'simple',
  });
  if (!Array.isArray(rows)) throw new Error(`Rock did not return a list for runsheet ${channelId}.`);
  if (rows.length >= ROWS_LIMIT) throw new Error(`Runsheet ${channelId} has more rows than this script reads.`);
  if ((rows as Item[]).some((row) => row.ContentChannelId !== channelId)) throw new Error(`Rock answered with another runsheet than ${channelId}.`);
  return rows as Item[];
}

/** Read the runsheet activity field from Rock before allowing a backfill. */
export async function hasSongKeysField(rock: TemplateRock): Promise<boolean> {
  const types = await rock.get('/EntityTypes', { $filter: "Name eq 'Rock.Model.ContentChannelItem'", $select: 'Id' });
  if (!Array.isArray(types) || !types[0]?.Id) throw new Error('Could not resolve the activity entity type.');
  const fields = await rock.get('/Attributes', {
    $filter: `EntityTypeId eq ${types[0].Id} and EntityTypeQualifierColumn eq 'ContentChannelTypeId' and EntityTypeQualifierValue eq '${RUNSHEET_CONTENT_CHANNEL_TYPE_ID}' and Key eq 'SONGKEYS'`,
  });
  if (!Array.isArray(fields)) throw new Error('Rock did not return the activity fields.');
  return fields.some((field) => field.Key === 'SONGKEYS');
}
