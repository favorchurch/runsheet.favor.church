import 'server-only';

import { HIDDEN_ATTRIBUTE_KEYS, isPersonColumn, SECTION_ATTRIBUTE_KEY, SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { assertChannelAnswer } from '@/lib/rockChannelAnswer';
import { isRestrictedColumn } from '@/lib/v3/plan/planModel';
import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { isTemplateChannelName, toTemplateRecord, type TemplateChannel } from '@/lib/v3/templates/model';
import { rockGetPublic } from '@/server-actions/internal/rockFetch';
import { isRockNotFound } from '@/server-actions/runsheetAuthorization';
import type { DynamicAttributeColumn, RunsheetColumnMetadata, RunsheetDetails, RunsheetItemRow } from '@/types/Runsheet';

/** Rock's `ContentChannelItem` entity type, used to find item attributes. */
const CONTENT_CHANNEL_ITEM_ENTITY_TYPE_ID = 208;
const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;
/** Keeps an OData $filter under IIS's 2048-byte URL limit. */
const LOOKUP_BATCH_SIZE = 15;

/**
 * What the shared cache holds for a channel. `loadedAt` is when Rock was read (not when the entry
 * was served), so the plan reports how old its content really is.
 */
export interface SharedPlanEntry {
  details: RunsheetDetails;
  loadedAt: string;
  /** Opt-in server-only row identity for copy planning. Never returned by getServicePlan. */
  rowLineage?: Record<number, string>;
  /** Opt-in with rowLineage: whether this runsheet can hold a song. `details.columns` never lists SONGITEMID. */
  hasSongField?: boolean;
}

/** The runsheet is gone, or is not a runsheet channel. */
export class SharedPlanNotFoundError extends Error {
  constructor() {
    super('Runsheet not found.');
  }
}

interface RockChannel {
  Id: number;
  Name: string;
  Description?: string;
  ForeignKey?: string;
  ChannelUrl?: string;
  ContentChannelTypeId: number;
}

interface RockAttributeValueEntry {
  Value?: string | null;
  PersistedTextValue?: string | null;
  ValueFormatted?: string | null;
}

interface RockItem {
  Id: number;
  Title?: string | null;
  Order?: number | null;
  StartDateTime?: string | null;
  AttributeValues?: Record<string, RockAttributeValueEntry | undefined> | null;
}

/**
 * One cell as the runsheet editor wrote it. `Value` is the raw stored value, so a save reads back
 * as saved (Rock's persisted text lags the write); a person cell is the exception, since Rock
 * stores an alias GUID in `Value` and the readable name in the persisted text.
 */
function readCellValue(entry: RockAttributeValueEntry | undefined, isPerson: boolean): string {
  if (isPerson) return entry?.PersistedTextValue || entry?.Value || entry?.ValueFormatted || '';
  if (typeof entry?.Value === 'string') return entry.Value;
  return entry?.PersistedTextValue || entry?.ValueFormatted || '';
}

function looksLikePersonKey(value: string): boolean {
  return /^\d+$/.test(value) || /^[0-9a-fA-F-]{32,36}$/.test(value);
}

function chunk<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size));
  return chunks;
}

/** Resolves stored person keys (alias GUIDs or ids) to display names in at most two batched passes. */
export async function resolvePersonNames(keys: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const byId = new Map<string, string[]>();

  await Promise.all(
    chunk([...new Set(keys)], LOOKUP_BATCH_SIZE).map(async (batch) => {
      try {
        const matches = (await rockGetPublic('/AttributeValues', {
          $filter: batch.map((key) => `Value eq '${key.replace(/'/g, "''")}'`).join(' or '),
          $top: batch.length,
          $select: 'Value,PersistedTextValue,ValueAsPersonId',
        })) as Array<{ Value?: string; PersistedTextValue?: string; ValueAsPersonId?: number | null }> | null;
        const matchByKey = new Map((matches ?? []).filter((match) => match?.Value).map((match) => [match.Value as string, match]));
        for (const key of batch) {
          const match = matchByKey.get(key);
          if (match?.PersistedTextValue) {
            names.set(key, match.PersistedTextValue);
            continue;
          }
          const personId = match?.ValueAsPersonId ?? (/^\d+$/.test(key) ? key : null);
          if (personId) byId.set(String(personId), [...(byId.get(String(personId)) ?? []), key]);
        }
      } catch (error) {
        console.error('[v3-plan] person lookup failed:', error instanceof Error ? error.message : error);
      }
    }),
  );

  await Promise.all(
    chunk([...byId.keys()], LOOKUP_BATCH_SIZE).map(async (batch) => {
      try {
        const people = (await rockGetPublic('/People', {
          $filter: batch.map((id) => `Id eq ${id}`).join(' or '),
          $select: 'Id,FirstName,LastName',
          $top: batch.length,
        })) as Array<{ Id: number; FirstName?: string; LastName?: string }> | null;
        for (const person of people ?? []) {
          if (!person?.FirstName) continue;
          const fullName = `${person.FirstName} ${person.LastName || ''}`.trim();
          for (const key of byId.get(String(person.Id)) ?? []) names.set(key, fullName);
        }
      } catch (error) {
        console.error('[v3-plan] person lookup failed:', error instanceof Error ? error.message : error);
      }
    }),
  );

  // A key that could not be resolved falls back to itself rather than failing the load.
  for (const key of keys) if (!names.has(key)) names.set(key, key);
  return names;
}

function parseColumnMetadata(channelUrl: string | undefined): RunsheetColumnMetadata | undefined {
  if (!channelUrl) return undefined;
  try {
    const parsed = typeof channelUrl === 'string' ? JSON.parse(channelUrl) : channelUrl;
    if (!parsed || typeof parsed !== 'object') return undefined;
    return {
      order: Array.isArray(parsed.order) ? parsed.order : undefined,
      widths: parsed.widths && typeof parsed.widths === 'object' ? parsed.widths : undefined,
    };
  } catch {
    return undefined;
  }
}

function sortColumns(columns: DynamicAttributeColumn[], order: string[] | undefined): void {
  if (!order || order.length === 0) return;
  const position = new Map(order.map((key, index) => [key, index]));
  const rank = (col: DynamicAttributeColumn) => position.get(col.key) ?? Number.MAX_SAFE_INTEGER;
  columns.sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
}

/**
 * Reads one runsheet from Rock for the shared plan cache: the same content `rockGetRunsheetDetails`
 * returns, but with no caller in scope, because a cached function cannot read the request's session.
 * That makes it safe to call only after `requireV3ChannelViewAccess` allowed the caller, which is
 * why it is reachable only through `readSharedPlanDetails`.
 *
 * Whatever depends on the person asking stays out of the result: values of a restricted
 * (preacher-notes) column are dropped, so everything held here is visible to every permitted viewer.
 * Read straight from Rock, with no cache of its own: the data cache around it owns freshness.
 */
export async function loadSharedPlanDetails(channelId: number, forCopy = false): Promise<SharedPlanEntry> {
  const loadedAt = new Date().toISOString();
  // Rock answers a channel that is not there with 404. An empty answer is a failed read.
  const channel = (await rockGetPublic(`/ContentChannels/${channelId}`, undefined, true).catch((error: unknown) => {
    throw isRockNotFound(error) ? new SharedPlanNotFoundError() : error;
  })) as RockChannel;
  assertChannelAnswer(channel, channelId);
  if (channel.ContentChannelTypeId !== RUNSHEET_CONTENT_CHANNEL_TYPE_ID) throw new SharedPlanNotFoundError();

  const typeId = channel.ContentChannelTypeId;
  const [attributes, items, template] = (await Promise.all([
    rockGetPublic(
      '/Attributes',
      {
        $filter:
          `EntityTypeId eq ${CONTENT_CHANNEL_ITEM_ENTITY_TYPE_ID} and ` +
          `((EntityTypeQualifierColumn eq 'ContentChannelTypeId' and EntityTypeQualifierValue eq '${typeId}') or ` +
          `(EntityTypeQualifierColumn eq 'ContentChannelId' and EntityTypeQualifierValue eq '${channelId}'))`,
        $orderby: 'Order asc,Id asc',
      },
      true,
      { mustBeList: true },
    ),
    rockGetPublic(
      '/ContentChannelItems',
      { $filter: `ContentChannelId eq ${channelId}`, $orderby: 'Order asc', loadAttributes: 'simple' },
      true,
      { mustBeList: true },
    ),
    // A template's own name is a channel attribute. A service's attributes are never read here: the preacher notes are among them.
    // Without it the template still opens, under its channel's name.
    isTemplateChannelName(channel.Name)
      ? rockGetPublic(`/ContentChannels/${channelId}`, { loadAttributes: 'simple' }, true).catch((error: unknown) => {
          console.error('[v3-plan] template name read failed:', error instanceof Error ? error.message : error);
          return null;
        })
      : null,
  ])) as [Array<{ Id: number; Key: string; Name: string; FieldTypeId?: number }>, RockItem[], TemplateChannel | null];

  const columnMetadata = parseColumnMetadata(channel.ChannelUrl);
  const templateName = toTemplateRecord(template)?.name;
  const columns: DynamicAttributeColumn[] = attributes
    .filter((attr) => !HIDDEN_ATTRIBUTE_KEYS.includes(attr.Key))
    .map((attr) => ({
      id: attr.Id,
      key: attr.Key,
      name: attr.Name,
      fieldTypeId: attr.FieldTypeId,
      width: columnMetadata?.widths?.[attr.Key],
    }));
  sortColumns(columns, columnMetadata?.order);

  // Restricted columns stay listed (the plan model needs them to hide a restricted detail column)
  // but their values are never read.
  const restrictedKeys = new Set(columns.filter(isRestrictedColumn).map((col) => col.key));
  const valueColumns = columns.filter((col) => !restrictedKeys.has(col.key));
  const personKeys = items.flatMap((item) =>
    valueColumns.filter(isPersonColumn).flatMap((col) => {
      const raw = readCellValue(item.AttributeValues?.[col.key], true).trim();
      return raw && looksLikePersonKey(raw) ? [raw] : [];
    }),
  );
  const personNames = personKeys.length > 0 ? await resolvePersonNames(personKeys) : new Map<string, string>();

  const rows: RunsheetItemRow[] = items.map((item) => {
    const attrs = item.AttributeValues ?? {};
    const rawValue = (key: string) => (restrictedKeys.has(key) ? '' : attrs[key]?.Value || '');

    const attributeValues: Record<string, string> = {};
    for (const col of valueColumns) {
      const isPerson = isPersonColumn(col);
      let value = readCellValue(attrs[col.key], isPerson);
      if (value && isPerson && looksLikePersonKey(value.trim())) value = personNames.get(value.trim()) || value;
      attributeValues[col.key] = value;
    }
    // Never a column, but the row keeps it: it is what makes the row a section heading.
    const section = rawValue(SECTION_ATTRIBUTE_KEY);
    if (section) attributeValues[SECTION_ATTRIBUTE_KEY] = section;
    const songKeys = rawValue(SONG_KEYS_FIELD_KEY);
    if (songKeys) attributeValues[SONG_KEYS_FIELD_KEY] = songKeys;
    // The activity title attribute is the source of truth; Rock's Title is its plain-text mirror.
    const title = attributeValues[TITLE_FIELD_KEY] || item.Title || '';
    attributeValues[TITLE_FIELD_KEY] = title;

    const duration = parseFloat(rawValue(DURATION_FIELD_KEY));
    const songItemId = parseInt(rawValue(SONG_FIELD_KEY), 10);
    const siblingKey = rawValue(SIBLINGKEY_ATTRIBUTE_KEY).trim();
    return {
      id: item.Id,
      title,
      order: item.Order || 0,
      startDateTime: item.StartDateTime || '',
      duration: Number.isNaN(duration) ? 0 : duration,
      attributeValues,
      songItemId: Number.isNaN(songItemId) ? null : songItemId,
      detail: attributeValues.DESCRIPTION || attributeValues.DETIAL || rawValue('DETIAL'),
      ...(siblingKey ? { siblingKey } : {}),
    };
  });

  const copyFacts: Pick<SharedPlanEntry, 'rowLineage' | 'hasSongField'> = forCopy
    ? {
        rowLineage: Object.fromEntries(items.flatMap((item) => {
          const key = item.AttributeValues?.[SIBLINGKEY_ATTRIBUTE_KEY]?.Value?.trim();
          return key ? [[item.Id, key]] : [];
        })),
        hasSongField: (attributes ?? []).some((attr) => attr.Key === SONG_FIELD_KEY),
      }
    : {};
  return {
    loadedAt,
    ...copyFacts,
    details: {
      channelId,
      name: channel.Name,
      ...(templateName ? { templateName } : {}),
      subtitle: channel.Description || '',
      startTime: channel.ForeignKey || '',
      columnMetadata,
      contentChannelTypeId: typeId,
      columns,
      items: rows,
      ...((attributes ?? []).some((attr) => attr.Key === SECTION_ATTRIBUTE_KEY) ? { sectionsEnabled: true as const } : {}),
      ...((attributes ?? []).some((attr) => attr.Key === SONG_KEYS_FIELD_KEY) ? { songKeysEnabled: true as const } : {}),
    },
  };
}
