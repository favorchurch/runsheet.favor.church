'use server';

import { serverLog } from '@/lib/serverLog';
import { SONG_KEYS_FIELD_KEY, isStoredSongKeys } from '@/lib/v3/songs/serviceKey';
import type {
  V3ChangeEntryInput,
  V3ChangeLogEntry,
  V3StoreUnavailableReason,
} from '@/lib/v3/store/types';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import {
  buildRockChannelSnapshot,
  diffRockChannelStates,
  fetchRockChannelState,
  ROCK_ORDER_FIELD_KEY,
  ROCK_TITLE_FIELD_KEY,
  type RockChannelState,
  type RockSaveScope,
} from '@/server-actions/v3/internal/rockChannelState';
import { appendChannelChanges } from '@/server-actions/v3/internal/storeRepository';
import { withSectionSummaries } from '@/server-actions/v3/plan/sectionSummaries';
import type {
  BulkSaveResult,
  DynamicAttributeColumn,
  RunsheetColumnMetadata,
  RunsheetItemRow,
} from '@/types/Runsheet';

const log = serverLog('v3SaveWithChangeLog');

export interface V3SaveRunsheetWithHistoryInput {
  channelId: number;
  items: RunsheetItemRow[];
  deletedItemIds: (number | string)[];
  columns?: DynamicAttributeColumn[];
  subtitle?: string;
  startTime?: string;
  columnMetadata?: RunsheetColumnMetadata;
  /**
   * Ignored: the change log is derived by diffing Rock before and after the save, so caller text
   * never reaches history. Kept so existing callers still type-check.
   */
  changes?: V3ChangeEntryInput[];
  /** Any non-null value asks for a version snapshot, which the server builds from Rock after the save. */
  snapshot?: Record<string, unknown> | null;
  /** Ignored: free text could carry restricted notes. */
  snapshotSummary?: string | null;
}

export interface V3SaveRunsheetWithHistoryResult extends BulkSaveResult {
  storeAvailable: boolean;
  storeUnavailableReason?: V3StoreUnavailableReason;
  historyRecorded: boolean;
  revision?: number | null;
  recordedEntries?: V3ChangeLogEntry[];
  storeError?: string;
}

function toRockId(raw: unknown): number | null {
  const id = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * The field keys `rockBulkSaveRunsheetItems` writes for an existing row with `changedKeys`, mirroring
 * its patch rules; `null` (every field) for a new row or a full-row save.
 */
function savedFieldKeys(item: RunsheetItemRow): ReadonlySet<string> | null {
  const changed = item.changedKeys;
  if (item.isNew || !changed) return null;
  const keys = new Set<string>(changed);
  if (changed.includes('title') || changed.includes('ACTIVITYTITLE')) keys.add(ROCK_TITLE_FIELD_KEY);
  if (changed.includes('order')) keys.add(ROCK_ORDER_FIELD_KEY);
  if (changed.includes('duration')) keys.add('DURATION');
  // A save that writes the song clears the key when the song changes.
  if (keys.has('SONGITEMID') || keys.has('songItemId')) {
    keys.add('SONGITEMID');
    keys.add(SONG_KEYS_FIELD_KEY);
  }
  return keys;
}

/** Rock ids the save touched (rows sent, deleted, created) and the fields it wrote on each. */
function buildSaveScope(input: V3SaveRunsheetWithHistoryInput, rockResult: BulkSaveResult): RockSaveScope {
  const scope: RockSaveScope = new Map();
  const itemsByClientId = new Map(input.items.map((item) => [String(item.id), item]));
  for (const item of input.items) {
    const id = toRockId(item.id);
    if (id !== null) scope.set(id, savedFieldKeys(item));
  }
  for (const result of rockResult.results ?? []) {
    const id = toRockId(result.rockId);
    if (!result.ok || id === null || scope.has(id)) continue;
    const item = itemsByClientId.get(String(result.clientId));
    scope.set(id, item ? savedFieldKeys(item) : null);
  }
  for (const raw of input.deletedItemIds) {
    const id = toRockId(raw);
    if (id !== null) scope.set(id, null);
  }
  return scope;
}

/**
 * Saves runsheet edits to Rock, then records the change log and optional version snapshot in the
 * V3 store when configured. History is derived from Rock itself (a read before and after the
 * save), so neither entries nor snapshots carry caller-authored text.
 *
 * When the V3 store is not configured (or fails transiently), the Rock save still succeeds
 * and the response indicates `storeAvailable: false` / `historyRecorded: false`.
 */
export async function v3SaveRunsheetWithHistory(
  input: V3SaveRunsheetWithHistoryInput,
): Promise<V3SaveRunsheetWithHistoryResult> {
  const config = getV3StoreConfig();
  // The one save a browser hands rows to as they are: a key it would write has to be from the list.
  const badKey = input.items.some((item) => {
    const keys = item.attributeValues?.[SONG_KEYS_FIELD_KEY];
    const written = item.isNew || typeof item.id === 'string' || item.changedKeys?.includes(SONG_KEYS_FIELD_KEY);
    return keys !== undefined && written && (typeof keys !== 'string' || !isStoredSongKeys(keys));
  });
  if (badKey) return { success: false, error: 'Invalid song key.', storeAvailable: config !== null, historyRecorded: false };
  const access = config ? await requireV3ChannelEditAccess(input.channelId) : null;

  let before: RockChannelState | null = null;
  if (access?.allowed) {
    try {
      before = await fetchRockChannelState(input.channelId);
    } catch (error) {
      log.warn('Could not read Rock before saving; history will be skipped:', error instanceof Error ? error.message : error);
    }
  }

  const rockResult = await rockBulkSaveRunsheetItems(
    input.channelId,
    input.items,
    input.deletedItemIds,
    input.columns,
    input.subtitle,
    input.startTime,
    input.columnMetadata,
  );

  if (!rockResult.success) {
    return { ...rockResult, storeAvailable: config !== null, historyRecorded: false };
  }

  if (!config || !access) {
    return {
      ...rockResult,
      storeAvailable: false,
      storeUnavailableReason: 'unconfigured',
      historyRecorded: false,
      revision: null,
      recordedEntries: [],
    };
  }

  if (!access.allowed) {
    return { ...rockResult, storeAvailable: true, historyRecorded: false, storeError: access.error };
  }

  try {
    if (!before) throw new Error('Rock state before the save is unavailable.');
    const after = await fetchRockChannelState(input.channelId);
    const entries = diffRockChannelStates(before, after, buildSaveScope(input, rockResult));
    if (entries.length === 0) {
      return { ...rockResult, storeAvailable: true, historyRecorded: false, revision: null, recordedEntries: [] };
    }

    const recorded = await appendChannelChanges(config, {
      channelId: input.channelId,
      actor: access.actor,
      entries: await withSectionSummaries(input.channelId, entries),
      snapshot: input.snapshot != null ? buildRockChannelSnapshot(after) : null,
      snapshotSummary: null,
    });

    return {
      ...rockResult,
      storeAvailable: true,
      historyRecorded: true,
      revision: recorded.revision,
      recordedEntries: recorded.entries,
    };
  } catch (error) {
    log.warn(
      'Rock save succeeded, but recording V3 change log failed:',
      error instanceof Error ? error.message : error,
    );
    return {
      ...rockResult,
      storeAvailable: true,
      historyRecorded: false,
      storeError: 'Change history could not be recorded right now.',
    };
  }
}
