'use server';

import { callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import type { DynamicAttributeColumn, RunsheetItemRow, RunsheetColumnMetadata } from '@/types/Runsheet';
import { isPersonColumn, HIDDEN_ATTRIBUTE_KEYS, SECTION_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { SONG_KEYS_FIELD_KEY } from '@/lib/v3/songs/serviceKey';
import { hasGrowRole } from '@/lib/permissions';
import { assertChannelAnswer } from '@/lib/rockChannelAnswer';
import { isGlobalRunsheetTitle } from '@/lib/runsheetCampus';
import { hasActiveFillToken } from '@/lib/v3/global/fillToken';
import { canEditRunsheetChannel, canViewRunsheetChannel, globalRosteredOccurrences } from '@/lib/runsheetChannelAccess';
import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { fetchGlobalSchedules } from '@/server-actions/v3/global/rockGlobalSchedules';
import { assertRunsheetViewAccess, isRockNotFound } from '@/server-actions/runsheetAuthorization';

/** Rock's `ContentChannelItem` entity type, used to find item attributes. */
const CONTENT_CHANNEL_ITEM_ENTITY_TYPE_ID = 208;
const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;
/**
 * One denial for a missing id, a non-runsheet channel and a channel outside
 * the caller's view scope, so a probe cannot tell them apart.
 */
const NOT_FOUND = 'Runsheet not found.';

/** Passed to `rockGet` to skip the read caches (see rockGetRunsheetDetails). */
const NO_CACHE = true;

function notFound(channelId: number, reason: string) {
  console.warn('[runsheet-access] details denied as not found', { channelId, reason });
  return { success: false, error: NOT_FOUND };
}

/** The shape Rock returns for one entry of a `loadAttributes=simple` item. */
interface RockAttributeValueEntry {
  Value?: string | null;
  PersistedTextValue?: string | null;
  ValueFormatted?: string | null;
}

/**
 * Reads one cell out of Rock's attribute entry.
 *
 * `Value` is the raw stored value: exactly what the runsheet editor wrote, so a
 * save followed by a read round-trips. `PersistedTextValue` is Rock's cached
 * display text for the value, refreshed separately from the write
 * (`IsPersistedValueDirty`), so it can lag behind or be formatted differently.
 * Preferring it for ordinary cells meant a just-saved cell could read back as
 * its old or reformatted text: the saved edit looked reverted, and the editor
 * saw a difference from what it had saved and asked to save again. An emptied
 * cell (`Value` is `''`) must read back empty, not fall through to the old text.
 *
 * Person cells are the exception: Rock stores a person alias GUID in `Value`,
 * and the persisted text is the readable name.
 */
function readCellValue(attrObj: RockAttributeValueEntry | undefined, isPerson: boolean): string {
  if (isPerson) {
    return attrObj?.PersistedTextValue || attrObj?.Value || attrObj?.ValueFormatted || '';
  }
  if (typeof attrObj?.Value === 'string') return attrObj.Value;
  return attrObj?.PersistedTextValue || attrObj?.ValueFormatted || '';
}

/** Resolved person names, memoised per server instance. */
const personNameCache = new Map<string, string>();

function looksLikePersonKey(value: string): boolean {
  return /^\d+$/.test(value) || /^[0-9a-fA-F-]{32,36}$/.test(value);
}

/**
 * Turns a Person attribute's stored value into a display name.
 *
 * Rock stores Person attributes as a PersonAlias GUID (or occasionally a bare
 * person id), so a raw read shows an opaque key. Rock usually keeps the rendered
 * name alongside it in `AttributeValue.PersistedTextValue`, which is checked
 * first; otherwise the person record is fetched directly.
 */
/**
 * Resolves every person-column cell's stored key to a display name in at most
 * two Rock API calls total, regardless of how many rows/cells need it.
 *
 * Resolving one cell at a time (one `/AttributeValues` + one `/People` round
 * trip per cell) was the actual cause of multi-minute runsheet loads: on a
 * serverless deploy each request gets a fresh function instance, so
 * `personNameCache` starts empty every time and every person cell paid for a
 * live, sequential Rock round trip on every single page view/refresh.
 */
async function resolvePersonNamesBatch(rawValues: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const toResolve = new Set<string>();
  // A fresh read neither reads nor fills the memo, so it resolves names as Rock holds them now.
  const memo = callerWantsFreshReads() ? undefined : personNameCache;

  for (const rawValue of rawValues) {
    const trimmed = rawValue?.trim() ?? '';
    if (!trimmed || trimmed === 'undefined') continue;

    const cached = memo?.get(trimmed);
    if (cached) {
      result.set(trimmed, cached);
      continue;
    }

    // Already a name rather than an id/GUID.
    if (!looksLikePersonKey(trimmed)) {
      result.set(trimmed, trimmed);
      continue;
    }

    toResolve.add(trimmed);
  }

  if (toResolve.size === 0) return result;

  const keys = Array.from(toResolve);
  const BATCH_SIZE = 15; // Keep OData $filter string under IIS 2048-byte URL limit

  // 1. Chunk keys into batches of 15 and fetch AttributeValues in parallel
  const keyBatches: string[][] = [];
  for (let i = 0; i < keys.length; i += BATCH_SIZE) {
    keyBatches.push(keys.slice(i, i + BATCH_SIZE));
  }

  const byValue = new Map<string, any>();

  await Promise.all(
    keyBatches.map(async (batchKeys) => {
      try {
        const filter = batchKeys.map((key) => `Value eq '${key.replace(/'/g, "''")}'`).join(' or ');
        const matches = (await rockGet('/AttributeValues', {
          $filter: filter,
          $top: batchKeys.length,
          $select: 'Value,PersistedTextValue,ValueAsPersonId',
        })) as any[];

        for (const match of matches || []) {
          if (match?.Value) {
            byValue.set(match.Value, match);
          }
        }
      } catch (err) {
        console.error('Error fetching AttributeValues chunk:', err);
      }
    })
  );

  const idToKeys = new Map<string, string[]>();

  for (const key of keys) {
    const match = byValue.get(key);
    if (match?.PersistedTextValue) {
      memo?.set(key, match.PersistedTextValue);
      result.set(key, match.PersistedTextValue);
      continue;
    }

    const personId = match?.ValueAsPersonId ?? (/^\d+$/.test(key) ? key : null);
    if (personId) {
      const idKey = String(personId);
      idToKeys.set(idKey, [...(idToKeys.get(idKey) || []), key]);
    }
  }

  // 2. Chunk person IDs into batches of 15 and fetch People in parallel
  if (idToKeys.size > 0) {
    const personIds = Array.from(idToKeys.keys());
    const idBatches: string[][] = [];
    for (let i = 0; i < personIds.length; i += BATCH_SIZE) {
      idBatches.push(personIds.slice(i, i + BATCH_SIZE));
    }

    await Promise.all(
      idBatches.map(async (batchIds) => {
        try {
          const idFilter = batchIds.map((id) => `Id eq ${id}`).join(' or ');
          const people = (await rockGet('/People', {
            $filter: idFilter,
            $select: 'Id,FirstName,LastName',
            $top: batchIds.length,
          })) as any[];

          for (const person of people || []) {
            if (!person?.FirstName) continue;
            const fullName = `${person.FirstName} ${person.LastName || ''}`.trim();
            for (const key of idToKeys.get(String(person.Id)) || []) {
              memo?.set(key, fullName);
              result.set(key, fullName);
            }
          }
        } catch (err) {
          console.error('Error fetching People chunk:', err);
        }
      })
    );
  }

  // Anything still unresolved (lookup failed, orphaned reference) just
  // falls back to showing its raw stored key instead of blowing up the load.
  for (const key of keys) {
    if (!result.has(key)) result.set(key, key);
  }

  return result;
}

/**
 * Loads a runsheet channel, its dynamic columns, and every segment row.
 *
 * The runsheet itself (channel, columns, rows) is always read straight from
 * Rock, never from the Next.js Data Cache. That cache serves an entry once more
 * after its revalidate window while it refreshes in the background, whatever the
 * entry's age, and relies on tag purges on every write to stay correct. Neither
 * is good enough here: a runsheet opened after an edit came back as the version
 * from before it ("old on the first reload, new on the second"), and staff saved
 * over newer notes from that stale copy. Only the lookups that a save cannot
 * change (resolving a stored person to a name) stay cached.
 */
export async function rockGetRunsheetDetails(channelId: number) {
  try {
    if (!Number.isSafeInteger(channelId) || channelId <= 0) {
      return { success: false, error: 'Invalid runsheet.' };
    }

    const session = await getRockSession();
    const access = assertRunsheetViewAccess(session);
    if (!access.allowed) {
      return { success: false, error: access.error };
    }

    // Grow schedules are fetched on every branch, so a missing id and another
    // campus's runsheet make the same Rock calls.
    const [channel, growSchedules] = (await Promise.all([
      rockGet(`/ContentChannels/${channelId}`, undefined, NO_CACHE).catch((error: unknown) => {
        if (isRockNotFound(error)) return null;
        throw error;
      }),
      hasGrowRole(session) ? fetchGrowSchedules() : [],
    ])) as [{
      Id: number;
      Name: string;
      Guid?: string | null;
      ForeignId?: number | string | null;
      Description?: string;
      ForeignKey?: string;
      ChannelUrl?: string;
      ContentChannelTypeId: number;
    } | null, Awaited<ReturnType<typeof fetchGrowSchedules>>];

    if (!channel) return notFound(channelId, 'missing');
    assertChannelAnswer(channel, channelId);
    if (channel.ContentChannelTypeId !== RUNSHEET_CONTENT_CHANNEL_TYPE_ID) return notFound(channelId, 'not-runsheet');

    // A Global channel still carrying its fill token is partially seeded: not found until it clears.
    if (isGlobalRunsheetTitle(channel.Name) && hasActiveFillToken(channel)) {
      return notFound(channelId, 'filling');
    }

    // Defense in depth: the channel list already scopes by campus, but this
    // blocks a direct/shared link to a channel outside the user's campus too.
    let canView = canViewRunsheetChannel(session, channel.Name, growSchedules, { channelGuid: channel.Guid });
    if (!canView && isGlobalRunsheetTitle(channel.Name) && globalRosteredOccurrences(session).length > 0) {
      const globalSchedules = await fetchGlobalSchedules({ noCache: true });
      canView = canViewRunsheetChannel(session, channel.Name, growSchedules, {
        channelGuid: channel.Guid,
        globalSchedules,
      });
    }
    if (!canView) {
      return notFound(channelId, 'outside-view-scope');
    }

    let columnMetadata: RunsheetColumnMetadata | undefined = undefined;
    if (channel.ChannelUrl) {
      try {
        const parsed = typeof channel.ChannelUrl === 'string' ? JSON.parse(channel.ChannelUrl) : channel.ChannelUrl;
        if (parsed && typeof parsed === 'object') {
          columnMetadata = {
            order: Array.isArray(parsed.order) ? parsed.order : undefined,
            widths: parsed.widths && typeof parsed.widths === 'object' ? parsed.widths : undefined,
          };
        }
      } catch (err) {
        console.warn('Failed to parse ChannelUrl as columnMetadata JSON:', err);
      }
    }

    const typeId = channel.ContentChannelTypeId;

    // Item attributes can be attached to the channel type or to this channel.
    const rawAttrsPromise = rockGet(
      '/Attributes',
      {
        $filter:
          `EntityTypeId eq ${CONTENT_CHANNEL_ITEM_ENTITY_TYPE_ID} and ` +
          `((EntityTypeQualifierColumn eq 'ContentChannelTypeId' and EntityTypeQualifierValue eq '${typeId}') or ` +
          `(EntityTypeQualifierColumn eq 'ContentChannelId' and EntityTypeQualifierValue eq '${channelId}'))`,
        $orderby: 'Order asc,Id asc',
      },
      NO_CACHE,
      { mustBeList: true },
    );

    const rawItemsPromise = rockGet(
      '/ContentChannelItems',
      {
        $filter: `ContentChannelId eq ${channelId}`,
        $orderby: 'Order asc',
        loadAttributes: 'simple',
      },
      NO_CACHE,
      { mustBeList: true },
    );

    const [resolvedAttrs, resolvedItems] = await Promise.all([rawAttrsPromise, rawItemsPromise]);
    const rawAttrs = resolvedAttrs as any[];

    // DURATION drives the dedicated Start/End/Duration columns, SONGITEMID
    // is an internal reference to the linked Song, and SIBLINGKEY is the shared row key.
    // Preacher notes are for people who may edit this runsheet, also when they are an item column.
    const readsNotes = canEditRunsheetChannel(session, channel.Name, growSchedules);
    const columns: DynamicAttributeColumn[] = (rawAttrs || [])
      .filter((attr) => !HIDDEN_ATTRIBUTE_KEYS.includes(attr.Key))
      .filter((attr) => readsNotes || !(isRestrictedPreacherNoteField(attr.Key) || isRestrictedPreacherNoteField(attr.Name)))
      .map((attr) => ({
        id: attr.Id,
        key: attr.Key,
        name: attr.Name,
        fieldTypeId: attr.FieldTypeId,
        width: columnMetadata?.widths?.[attr.Key],
      }));

    if (columnMetadata?.order && columnMetadata.order.length > 0) {
      const orderMap = new Map<string, number>();
      columnMetadata.order.forEach((key, idx) => {
        orderMap.set(key, idx);
      });
      columns.sort((a, b) => {
        const orderA = orderMap.has(a.key) ? orderMap.get(a.key)! : Number.MAX_SAFE_INTEGER;
        const orderB = orderMap.has(b.key) ? orderMap.get(b.key)! : Number.MAX_SAFE_INTEGER;
        if (orderA !== orderB) return orderA - orderB;
        return 0;
      });
    }

    const rawItems = resolvedItems as any[];

    // Collect every person-column cell's raw value up front so all of them can
    // be resolved to display names in one or two batched Rock calls, instead
    // of one live round trip per cell (see resolvePersonNamesBatch above).
    const personKeysToResolve: string[] = [];
    for (const item of rawItems || []) {
      const attrs = item.AttributeValues || {};
      for (const col of columns) {
        if (!isPersonColumn(col)) continue;
        const rawVal = readCellValue(attrs[col.key], true);
        if (rawVal && looksLikePersonKey(rawVal.trim())) {
          personKeysToResolve.push(rawVal.trim());
        }
      }
    }
    const resolvedPersonNames = await resolvePersonNamesBatch(personKeysToResolve);

    const items: RunsheetItemRow[] = (rawItems || []).map((item) => {
        const attrs = item.AttributeValues || {};
        const getAttrVal = (key: string) => attrs[key]?.Value || '';

        const durationNum = parseFloat(getAttrVal('DURATION'));

        const attributeValues: Record<string, string> = {};

        for (const col of columns) {
          const attrObj = attrs[col.key];
          // `Value` is the raw stored value. `ValueFormatted` is Rock's own
          // rendering for admin-screen display — for MarkdownFieldType it
          // HTML-encodes the raw value first (our cells already store real
          // HTML), so preferring it here double-escapes entities like `&`
          // into `&amp;amp;`, which then only half-decodes back to `&amp;`
          // once rendered. `Value` is what the runsheet editor itself wrote
          // (see readCellValue for why the persisted text is not preferred).
          let rawVal = readCellValue(attrObj, isPersonColumn(col));

          if (rawVal && isPersonColumn(col) && looksLikePersonKey(rawVal.trim())) {
            rawVal = resolvedPersonNames.get(rawVal.trim()) || rawVal;
          }

          attributeValues[col.key] = rawVal;
        }

        // Never a column, but the row keeps it: it is what makes the row a section heading.
        const section = getAttrVal(SECTION_ATTRIBUTE_KEY);
        if (section) attributeValues[SECTION_ATTRIBUTE_KEY] = section;
        // Never a column either: kept so a copy of the row takes the key with its song.
        const songKeys = getAttrVal(SONG_KEYS_FIELD_KEY);
        if (songKeys) attributeValues[SONG_KEYS_FIELD_KEY] = songKeys;

        // The activity title attribute is the source of truth; Rock's own Title
        // column is the plain-text mirror kept for Rock's admin screens.
        const titleVal = attributeValues.ACTIVITYTITLE || item.Title || '';
        attributeValues.ACTIVITYTITLE = titleVal;

        const songItemIdNum = parseInt(getAttrVal('SONGITEMID'), 10);

        return {
          id: item.Id,
          title: titleVal,
          order: item.Order || 0,
          startDateTime: item.StartDateTime || '',
          duration: Number.isNaN(durationNum) ? 0 : durationNum,
          attributeValues,
          songItemId: Number.isNaN(songItemIdNum) ? null : songItemIdNum,
          detail: attributeValues.DESCRIPTION || attributeValues.DETIAL || getAttrVal('DETIAL') || '',
          anchorPreacher: attributeValues.PLATFORM || attributeValues.ANCHORPREACHER || getAttrVal('ANCHORPREACHER') || '',
          mainInstrument: attributeValues.MAININSTRUMENT || getAttrVal('MAININSTRUMENT') || '',
          ledLiveScreens:
            attributeValues['LED WALL'] || attributeValues.LEDLIVESCREENS || getAttrVal('LEDLIVESCREENS') || '',
          overlayBroadcast: attributeValues.OVERLAYBROADCAST || getAttrVal('OVERLAYBROADCAST') || '',
          lighting: attributeValues.LIGHTING || getAttrVal('LIGHTING') || '',
          audio: attributeValues.AUDIO || getAttrVal('AUDIO') || '',
        };
      });

    return {
      success: true,
      data: {
        channelId,
        name: channel.Name,
        subtitle: channel.Description || '',
        // Stored independently of Name/Description so editing Start Time never
        // touches the runsheet's title — Rock's `ForeignKey` is a free-text
        // field reserved for exactly this kind of external app bookkeeping.
        startTime: channel.ForeignKey || '',
        columnMetadata,
        contentChannelTypeId: typeId,
        columns,
        items,
        ...((rawAttrs || []).some((attr) => attr.Key === SECTION_ATTRIBUTE_KEY) ? { sectionsEnabled: true as const } : {}),
        ...((rawAttrs || []).some((attr) => attr.Key === SONG_KEYS_FIELD_KEY) ? { songKeysEnabled: true as const } : {}),
      },
    };
  } catch (err: any) {
    console.error('Error fetching runsheet details:', err);
    return {
      success: false,
      error: 'Failed to fetch runsheet details',
    };
  }
}
