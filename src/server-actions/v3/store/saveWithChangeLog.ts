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
  changes?: V3ChangeEntryInput[];
  snapshot?: Record<string, unknown> | null;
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

/**
 * Saves runsheet edits to Rock first, then records the change log and optional version snapshot
 * in the V3 store when configured.
 *
 * When the V3 store is not configured (or fails transiently), the Rock save still succeeds
 * and the response indicates `storeAvailable: false` / `historyRecorded: false`.
 */
export async function v3SaveRunsheetWithHistory(
  input: V3SaveRunsheetWithHistoryInput,
): Promise<V3SaveRunsheetWithHistoryResult> {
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
    return {
      ...rockResult,
      storeAvailable: getV3StoreConfig() !== null,
      historyRecorded: false,
    };
  }

  const config = getV3StoreConfig();
  if (!config) {
    return {
      ...rockResult,
      storeAvailable: false,
      storeUnavailableReason: 'unconfigured',
      historyRecorded: false,
      revision: null,
      recordedEntries: [],
    };
  }

  const changes = input.changes ?? [];
  if (changes.length === 0) {
    return {
      ...rockResult,
      storeAvailable: true,
      historyRecorded: false,
      revision: null,
      recordedEntries: [],
    };
  }

  const access = await requireV3ChannelEditAccess(input.channelId);
  if (!access.allowed) {
    return {
      ...rockResult,
      storeAvailable: true,
      historyRecorded: false,
      storeError: access.error,
    };
  }

  try {
    const recorded = await appendChannelChanges(config, {
      channelId: input.channelId,
      actor: access.actor,
      entries: changes,
      snapshot: input.snapshot ?? null,
      snapshotSummary: input.snapshotSummary ?? null,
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
