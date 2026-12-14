'use server';

import { serverLog } from '@/lib/serverLog';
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
  type RockChannelState,
} from '@/server-actions/v3/internal/rockChannelState';
import { appendChannelChanges } from '@/server-actions/v3/internal/storeRepository';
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

/** Rock ids the save touched: existing rows sent, rows deleted, and rows Rock created. */
function touchedItemIds(input: V3SaveRunsheetWithHistoryInput, rockResult: BulkSaveResult): Set<number> {
  const ids = new Set<number>();
  const add = (raw: unknown) => {
    const id = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
    if (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) ids.add(id);
  };
  for (const item of input.items) add(item.id);
  for (const id of input.deletedItemIds) add(id);
  for (const result of rockResult.results ?? []) if (result.ok) add(result.rockId);
  return ids;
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
    const entries = diffRockChannelStates(before, after, touchedItemIds(input, rockResult));
    if (entries.length === 0) {
      return { ...rockResult, storeAvailable: true, historyRecorded: false, revision: null, recordedEntries: [] };
    }

    const recorded = await appendChannelChanges(config, {
      channelId: input.channelId,
      actor: access.actor,
      entries,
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
