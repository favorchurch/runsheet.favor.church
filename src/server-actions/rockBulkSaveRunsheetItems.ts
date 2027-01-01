'use server';

import { SECTION_ATTRIBUTE_KEY, readRunsheetCellValue } from '@/constants/runsheetColumns';
import { SONG_KEYS_FIELD_KEY, isStoredSongKeys } from '@/lib/v3/songs/serviceKey';
import { putSongKeyBack, songNumber } from '@/server-actions/v3/internal/songKeys';
import { htmlToPlainText } from '@/lib/richText';
import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { assertAskedChannel } from '@/lib/rockChannelAnswer';
import { SIGNED_OUT_SAVE_MESSAGE, SIGNED_OUT_STATUS, sessionOrSignedOut } from '@/lib/signedOut';
import { rockDelete, rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import { invalidatePlanCache } from '@/server-actions/v3/internal/planCache';
import type { BulkSaveResult, DynamicAttributeColumn, ItemResult, RunsheetColumnMetadata, RunsheetItemRow } from '@/types/Runsheet';

/** Rock's `ContentChannelItem` entity type, used to find item attributes. */
const CONTENT_CHANNEL_ITEM_ENTITY_TYPE_ID = 208;

/** `Approved` on Rock's ContentChannelItem status enum. */
const CONTENT_CHANNEL_ITEM_STATUS_APPROVED = 2;

/**
 * Attribute id for `DURATION` on Favor's runsheet channels, used when the
 * channel's own attribute list does not include it (the grid filters DURATION
 * out of its columns, so it is not always present in what the client sends).
 */
const FALLBACK_DURATION_ATTRIBUTE_ID = 8432;

interface ResolvedChannel {
  contentChannelTypeId: number;
  columns: DynamicAttributeColumn[];
}

type Guard = () => Promise<void>;

/**
 * Rock writes of one save. Each call records that a write was sent before it goes out, so a request
 * that fails or times out after Rock applied it still counts and the shared plan gets purged.
 */
interface RockWrites {
  patch: typeof rockPatch;
  post: typeof rockPost;
  delete: typeof rockDelete;
  readonly sent: boolean;
}

function trackRockWrites(): RockWrites {
  let sent = false;
  return {
    patch: (...args) => {
      sent = true;
      return rockPatch(...args);
    },
    post: (...args) => {
      sent = true;
      return rockPost(...args);
    },
    delete: (...args) => {
      sent = true;
      return rockDelete(...args);
    },
    get sent() {
      return sent;
    },
  };
}

const INVALID_ITEM_ERROR = 'One or more runsheet items are not part of this runsheet.';

/** Returns the existing item ids so a client cannot write another channel's rows. */
async function fetchChannelItemIds(channelId: number, guard: Guard): Promise<Set<number>> {
  await guard();
  const rawItems = (await rockGet(
    '/ContentChannelItems',
    {
      $filter: `ContentChannelId eq ${channelId}`,
      $select: 'Id',
      $top: 5000,
    },
    true,
  )) as Array<{ Id?: number }> | null;

  return new Set(
    (rawItems || [])
      .map((item) => item?.Id)
      .filter((id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0),
  );
}

/**
 * Of ids missing from this channel, returns those that still exist in Rock
 * (i.e. belong to another channel). The rest were deleted — by another editor,
 * or by an earlier save the client is retrying — and are safe to treat as gone.
 */
async function fetchForeignItemIds(ids: number[], guard: Guard): Promise<Set<number>> {
  if (ids.length === 0) return new Set();

  await guard();
  const rawItems = (await rockGet(
    '/ContentChannelItems',
    { $filter: ids.map((id) => `Id eq ${id}`).join(' or '), $select: 'Id' },
    true,
  )) as Array<{ Id?: number }> | null;

  return new Set((rawItems || []).map((item) => item?.Id).filter((id): id is number => typeof id === 'number'));
}

/** Reads a channel's type and item attributes straight from Rock. */
async function resolveChannel(channelId: number, guard: Guard, writes: RockWrites, strictRowWrites: boolean): Promise<ResolvedChannel> {
  await guard();
  const channel = (await rockGet(`/ContentChannels/${channelId}`, undefined, true)) as {
    ContentChannelTypeId: number;
    ItemsManuallyOrdered: boolean;
  } | null;
  if (!channel?.ContentChannelTypeId) {
    throw new Error(`Content Channel ${channelId} not found`);
  }
  assertAskedChannel(channel, channelId);

  // Without this, Rock's own admin grid ignores our `Order` field and falls
  // back to sorting items by StartDateTime descending — showing the runsheet
  // bottom-to-top. Self-heals channels created before this flag was set.
  if (!strictRowWrites && !channel.ItemsManuallyOrdered) {
    await guard();
    await writes.patch(`/ContentChannels/${channelId}`, { ItemsManuallyOrdered: true });
  }

  await guard();
  const rawAttrs = (await rockGet(
    '/Attributes',
    {
      $filter:
        `EntityTypeId eq ${CONTENT_CHANNEL_ITEM_ENTITY_TYPE_ID} and ` +
        `((EntityTypeQualifierColumn eq 'ContentChannelTypeId' and EntityTypeQualifierValue eq '${channel.ContentChannelTypeId}') or ` +
        `(EntityTypeQualifierColumn eq 'ContentChannelId' and EntityTypeQualifierValue eq '${channelId}'))`,
      $orderby: 'Order asc,Id asc',
    },
    true,
  )) as any[];

  return {
    contentChannelTypeId: channel.ContentChannelTypeId,
    columns: (rawAttrs || []).map((attr) => ({
      id: attr.Id,
      key: attr.Key,
      name: attr.Name,
      fieldTypeId: attr.FieldTypeId,
    })),
  };
}

/**
 * Fetches every existing AttributeValue for one item in a single request.
 *
 * `EntityId` is only unique per attribute, so the attribute ids are part of the
 * filter — an EntityId-only query would also match rows belonging to other
 * entity types that happen to share the id.
 */
async function fetchExistingValues(itemId: number, attributeIds: number[], guard: Guard): Promise<{ ids: Map<number, number>; values: Map<number, string> }> {
  const ids = new Map<number, number>();
  const values = new Map<number, string>();
  if (attributeIds.length === 0) return { ids, values };

  const attributeFilter = attributeIds.map((id) => `AttributeId eq ${id}`).join(' or ');
  await guard();
  const existing = (await rockGet(
    '/AttributeValues',
    { $filter: `EntityId eq ${itemId} and (${attributeFilter})`, $select: 'Id,AttributeId,Value' },
    true,
  )) as any[];

  for (const value of existing || []) {
    if (value?.AttributeId && value?.Id && !ids.has(value.AttributeId)) {
      ids.set(value.AttributeId, value.Id);
      values.set(value.AttributeId, value.Value ?? '');
    }
  }

  return { ids, values };
}

async function saveAttributeValue(
  writes: RockWrites,
  existingValueIds: Map<number, number>,
  attributeId: number,
  entityId: number,
  value: string,
  guard: Guard,
  onConfirmedWrite?: (value: string) => void,
) {
  const existingId = existingValueIds.get(attributeId);

  if (existingId) {
    // A request already sent cannot be fenced by the lease if renewal fails while Rock processes it.
    await guard();
    await writes.patch(`/AttributeValues/${existingId}`, { Value: value });
    onConfirmedWrite?.(value);
  } else if (value) {
    // Nothing stored and nothing to store: skip rather than write an empty row.
    await guard();
    await writes.post('/AttributeValues', { AttributeId: attributeId, EntityId: entityId, Value: value });
    onConfirmedWrite?.(value);
  }
}

/**
 * Persists a runsheet: deletes removed segments, creates or updates the
 * rest, and writes dynamic attribute values. Supports incremental save via `changedKeys`.
 */
export async function rockBulkSaveRunsheetItems(
  channelId: number,
  items: RunsheetItemRow[],
  deletedItemIds: (number | string)[],
  columns?: DynamicAttributeColumn[],
  subtitle?: string,
  startTime?: string,
  columnMetadata?: RunsheetColumnMetadata,
  checkLease?: Guard,
  onConfirmedWrite?: (value: string) => void,
  strictRowWrites = false,
): Promise<BulkSaveResult> {
  const guard: Guard = checkLease ?? (async () => {});
  const writes = trackRockWrites();
  try {
    if (!Number.isSafeInteger(channelId) || channelId <= 0) {
      return { success: false, error: 'Invalid runsheet.' };
    }

    const session = await sessionOrSignedOut(getRockSession);
    if (!session) return { success: false, status: SIGNED_OUT_STATUS, error: SIGNED_OUT_SAVE_MESSAGE };
    // This must precede every write, including the self-healing
    // ItemsManuallyOrdered patch inside resolveChannel below.
    await guard();
    const access = await assertRunsheetEditAccess(session, channelId);
    if (!access.allowed) {
      return { success: false, error: access.error };
    }
    const refused = callerRefusal({ method: 'PATCH', path: '/ContentChannelItems' });
    if (refused) return { success: false, error: refused };

    const existingItemIds = await fetchChannelItemIds(channelId, guard);
    const numericDeletedIds = deletedItemIds.filter(
      (deletedId): deletedId is number =>
        typeof deletedId === 'number' &&
        Number.isSafeInteger(deletedId) &&
        deletedId > 0,
    );
    const itemIdsToDelete = numericDeletedIds.filter((deletedId) => existingItemIds.has(deletedId));
    const hasMalformedExistingItem = items.some((item) => {
      const isNewItem = typeof item.id === 'string' || item.isNew;
      // A numeric foreign id marked isNew skips ownership today only because the
      // isNew branch always POSTs with ContentChannelId and never PATCHes that id.
      // Preserve this invariant if the create/patch branch is refactored.
      if (isNewItem) return false;
      return typeof item.id !== 'number' || !Number.isSafeInteger(item.id);
    });
    if (hasMalformedExistingItem) {
      return { success: false, error: INVALID_ITEM_ERROR };
    }

    // Ids the client still holds that are no longer in this channel. A stale
    // client (retry after a partial save, undo past a save, or a concurrent
    // editor's delete) sends these legitimately, so only ids that now live in
    // another channel are rejected.
    const missingDeletedIds = numericDeletedIds.filter((deletedId) => !existingItemIds.has(deletedId));
    const missingItemIds = items
      .filter((item) => !(typeof item.id === 'string' || item.isNew) && !existingItemIds.has(item.id as number))
      .map((item) => item.id as number);
    const foreignItemIds = await fetchForeignItemIds([...new Set([...missingDeletedIds, ...missingItemIds])], guard);
    if (foreignItemIds.size > 0) {
      return { success: false, error: INVALID_ITEM_ERROR };
    }
    // Rows deleted from Rock but still shown in the client are recreated in
    // this channel, so the save matches what the editor sees.
    if (strictRowWrites && missingItemIds.length) {
      return { success: false, error: 'An activity was removed while you were copying.' };
    }
    const itemIdsToRecreate = new Set(missingItemIds);

    // The browser can call this action, so every key it would write is checked before the first write.
    const badKey = items.some((item) => {
      const keys: unknown = item.attributeValues?.[SONG_KEYS_FIELD_KEY];
      const written =
        typeof item.id === 'string' || item.isNew || itemIdsToRecreate.has(item.id) || item.changedKeys?.includes(SONG_KEYS_FIELD_KEY);
      return keys !== undefined && written && (typeof keys !== 'string' || !isStoredSongKeys(keys));
    });
    if (badKey) return { success: false, error: 'Invalid song key.' };

    // Resolve metadata only after the payload has passed the ownership check.
    // This may self-heal ItemsManuallyOrdered, so it remains after the shared
    // authorization gate and before any client-requested mutation.
    const channel = await resolveChannel(channelId, guard, writes, strictRowWrites);

    if (!strictRowWrites && subtitle !== undefined) {
      await guard();
      await writes.patch(`/ContentChannels/${channelId}`, { Description: subtitle });
    }

    // Stored in Rock's `ForeignKey` field — a free-text field reserved for
    // external app bookkeeping — so Start Time never touches the channel's
    // Name/Description, keeping it fully independent of the runsheet title.
    if (!strictRowWrites && startTime !== undefined) {
      await guard();
      await writes.patch(`/ContentChannels/${channelId}`, { ForeignKey: startTime });
    }

    if (!strictRowWrites && columnMetadata !== undefined) {
      await guard();
      await writes.patch(`/ContentChannels/${channelId}`, { ChannelUrl: JSON.stringify(columnMetadata) });
    }

    // 1. Delete removed items in parallel
    const deletePromises = itemIdsToDelete.map(async (deletedId) => { await guard(); return writes.delete(`/ContentChannelItems/${deletedId}`); });

    if (deletePromises.length > 0) {
      await Promise.all(deletePromises);
    }

    // 2. Use the channel & attribute metadata resolved above.
    // Client-supplied columns are restricted to the channel's attributes to prevent
    // forged or foreign AttributeIds from being written.
    const channelAttributeById = new Map(channel.columns.map((col) => [col.id, col]));
    const effectiveColumns = columns !== undefined
      ? columns
          .map((col) => {
            const channelCol = channelAttributeById.get(col.id);
            return channelCol ? { ...col, key: channelCol.key } : null;
          })
          .filter((col): col is DynamicAttributeColumn => col !== null)
      : channel.columns;

    // SECTION and SONGKEYS are written below from the row itself, never through the column list: callers' lists omit them.
    const allAttributeColumns = effectiveColumns.filter(
      (col) =>
        col.id && col.key !== 'DURATION' && col.key !== 'SONGITEMID' && col.key !== SECTION_ATTRIBUTE_KEY && col.key !== SONG_KEYS_FIELD_KEY,
    );
    const sectionAttributeId = channel.columns.find((col) => col.key === SECTION_ATTRIBUTE_KEY)?.id;
    const songKeysAttributeId = channel.columns.find((col) => col.key === SONG_KEYS_FIELD_KEY)?.id;

    const durationAttributeId =
      channel.columns.find((col) => col.key === 'DURATION')?.id ?? FALLBACK_DURATION_ATTRIBUTE_ID;
    const songItemIdAttributeId = channel.columns.find((col) => col.key === 'SONGITEMID')?.id;

    // 3. Process all items in parallel with Promise.allSettled to track individual results
    // Keep exact IDs returned by a successful create, even if its attributes then fail.
    // The guarded V3 command may roll back only the row it actually created.
    const createdIds = new Map<number | string, number>();
    const itemSettledResults = await Promise.allSettled(
      items.map(async (item): Promise<ItemResult> => {
        const isRecreatedItem = typeof item.id === 'number' && itemIdsToRecreate.has(item.id);
        const isNewItem = typeof item.id === 'string' || item.isNew || isRecreatedItem;
        // undefined means full write path; a recreated row has nothing stored yet
        const changedKeys = isRecreatedItem ? undefined : item.changedKeys;

        const richTitle = item.attributeValues?.ACTIVITYTITLE || item.title || '';
        const plainTitle = htmlToPlainText(richTitle) || 'New Segment';

        let itemId: number;

        const validStartDateTime =
          item.startDateTime && (item.startDateTime.includes('T') || item.startDateTime.includes('-'))
            ? new Date(item.startDateTime).toISOString()
            : undefined;

        // Check which fields need to be patched for ContentChannelItem
        const shouldPatchTitle = !changedKeys || changedKeys.includes('title') || changedKeys.includes('ACTIVITYTITLE');
        const shouldPatchOrder = !changedKeys || changedKeys.includes('order');
        const shouldPatchStart = !changedKeys || changedKeys.includes('startDateTime');

        if (isNewItem) {
          const postPayload: Record<string, any> = {
            ContentChannelId: channelId,
            ContentChannelTypeId: channel.contentChannelTypeId,
            Title: plainTitle,
            Order: item.order,
            Status: CONTENT_CHANNEL_ITEM_STATUS_APPROVED,
          };
          if (validStartDateTime) {
            postPayload.StartDateTime = validStartDateTime;
          }

          await guard();
          const created = await writes.post('/ContentChannelItems', postPayload);
          itemId = typeof created === 'number' ? created : created?.Id || created?.id || Number(created);
        } else {
          itemId = Number(item.id);
          const patchPayload: Record<string, any> = {};
          if (shouldPatchTitle) patchPayload.Title = plainTitle;
          if (shouldPatchOrder) patchPayload.Order = item.order;
          if (validStartDateTime && shouldPatchStart) {
            patchPayload.StartDateTime = validStartDateTime;
          }

          if (Object.keys(patchPayload).length > 0) {
            await guard();
            await writes.patch(`/ContentChannelItems/${itemId}`, patchPayload);
            if (shouldPatchTitle) onConfirmedWrite?.(plainTitle);
          }
        }

        if (!itemId || Number.isNaN(itemId) || itemId <= 0) {
          return { clientId: item.id, ok: false, error: 'Invalid Item ID returned from Rock' };
        }

        if (isNewItem) createdIds.set(item.id, itemId);

        // Filter attribute columns to write based on changedKeys (if defined)
        const attributeColumnsToWrite = changedKeys
          ? allAttributeColumns.filter((col) => changedKeys.includes(col.key))
          : allAttributeColumns;

        const shouldWriteDuration = !changedKeys || changedKeys.includes('DURATION') || changedKeys.includes('duration');
        const shouldWriteSongItemId =
          songItemIdAttributeId && (!changedKeys || changedKeys.includes('SONGITEMID') || changedKeys.includes('songItemId'));

        // Written only when the row carries it. A whole-row save never blanks it: clearing it takes a
        // changedKeys entry. A row being created has nothing to overwrite, so any value it holds is written.
        const section = item.attributeValues?.[SECTION_ATTRIBUTE_KEY];
        const writtenSectionId =
          section !== undefined && (!isNewItem && changedKeys ? changedKeys.includes(SECTION_ATTRIBUTE_KEY) : section !== '')
            ? sectionAttributeId
            : undefined;

        // A new row takes the key it holds. On a stored row only a save that names the key writes it: one
        // that carries the whole row would put back the key it loaded, also onto another song.
        const songKeys = item.attributeValues?.[SONG_KEYS_FIELD_KEY];
        const writtenKeyId =
          songKeys !== undefined && (isNewItem ? songKeys !== '' : changedKeys?.includes(SONG_KEYS_FIELD_KEY))
            ? songKeysAttributeId
            : undefined;
        // Read beside the song, to clear the key when the song changes.
        const readKeyId = !isNewItem && shouldWriteSongItemId ? songKeysAttributeId : undefined;

        const targetAttributeIds: number[] = [
          ...attributeColumnsToWrite.map((col) => col.id),
          ...(shouldWriteDuration ? [durationAttributeId] : []),
          ...(shouldWriteSongItemId ? [songItemIdAttributeId] : []),
          ...(writtenSectionId ? [writtenSectionId] : []),
          ...(songKeysAttributeId && (writtenKeyId || readKeyId) ? [songKeysAttributeId] : []),
        ];

        // For brand new items, we know no attribute values exist yet — skip the extra GET query
        const { ids: existingValueIds, values: existingValues } = isNewItem
          ? { ids: new Map<number, number>(), values: new Map<number, string>() }
          : await fetchExistingValues(itemId, targetAttributeIds, guard);

        const songValue = item.songItemId != null ? String(item.songItemId) : '';
        const storedSong = songItemIdAttributeId ? existingValues.get(songItemIdAttributeId) ?? '' : '';
        const songChanged = Boolean(readKeyId) && songNumber(storedSong) !== songNumber(songValue);
        const storedKeys = readKeyId ? existingValues.get(readKeyId) ?? '' : '';
        // The old key goes before the new song is stored, so it is never left on a song it was not set for.
        if (songChanged && storedKeys) {
          await saveAttributeValue(writes, existingValueIds, readKeyId as number, itemId, '', guard);
        }

        // Save target attribute values concurrently
        const savePromises: Promise<void>[] = [];

        for (const col of attributeColumnsToWrite) {
          const value =
            col.key === 'ACTIVITYTITLE' && item.attributeValues?.ACTIVITYTITLE === undefined
              ? richTitle
              : readRunsheetCellValue(item, col.key);

          savePromises.push(saveAttributeValue(writes, existingValueIds, col.id, itemId, value, guard, onConfirmedWrite));
        }

        if (shouldWriteDuration) {
          savePromises.push(
            saveAttributeValue(writes, existingValueIds, durationAttributeId, itemId, String(item.duration || 0), guard, onConfirmedWrite),
          );
        }

        let songFailed = false;
        if (shouldWriteSongItemId && songItemIdAttributeId) {
          savePromises.push(
            saveAttributeValue(writes, existingValueIds, songItemIdAttributeId, itemId, songValue, guard, onConfirmedWrite).catch((error) => {
              songFailed = true;
              throw error;
            }),
          );
        }

        if (writtenKeyId) {
          savePromises.push(
            saveAttributeValue(writes, existingValueIds, writtenKeyId, itemId, songKeys ?? '', guard, onConfirmedWrite),
          );
        }

        if (writtenSectionId) {
          savePromises.push(
            saveAttributeValue(writes, existingValueIds, writtenSectionId, itemId, section ?? '', guard, onConfirmedWrite),
          );
        }

        if (savePromises.length > 0) {
          // Finish every in-flight attribute update before reporting failure or rolling back.
          const settled = await Promise.allSettled(savePromises);
          if (songFailed && songChanged) {
            await putSongKeyBack({
              itemId,
              songAttributeId: songItemIdAttributeId as number,
              keyAttributeId: readKeyId as number,
              song: storedSong,
              key: storedKeys,
              sent: writtenKeyId ? songKeys : '',
            }).catch((error) => console.error('Could not put a song key back:', error));
          }
          const rejected = settled.find((write) => write.status === 'rejected');
          if (rejected?.status === 'rejected') throw rejected.reason;
        }

        return { clientId: item.id, rockId: itemId, ok: true };
      }),
    );

    const itemResults: ItemResult[] = itemSettledResults.map((res, index) => {
      if (res.status === 'fulfilled') {
        return res.value;
      }
      return {
        clientId: items[index].id,
        ...(createdIds.has(items[index].id) ? { rockId: createdIds.get(items[index].id) } : {}),
        ok: false,
        error: 'Failed to save item',
      };
    });

    const hasErrors = itemResults.some((r) => !r.ok);
    return {
      success: !hasErrors,
      results: itemResults,
      ...(hasErrors ? { error: 'Some items failed to save' } : {}),
    };
  } catch (err: any) {
    if (err instanceof CallerRefused) return { success: false, error: err.message };
    console.error('Error bulk-saving runsheet items:', err);
    return { success: false, error: 'Failed to save changes to Rock' };
  } finally {
    // Once per save, whatever the outcome: a partly failed save still changed Rock. Every caller
    // (version restore, classic editor, copy changes, service creation) gets a fresh shared plan.
    if (writes.sent) invalidatePlanCache(channelId);
  }
}
