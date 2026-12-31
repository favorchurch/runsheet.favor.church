'use server';

import { z } from 'zod';
import { serverLog } from '@/lib/serverLog';
import type {
  V3ChangeEntryInput,
  V3GetChangeLogResult,
  V3GetVersionHistoryResult,
  V3RecordChangesResult,
} from '@/lib/v3/store/types';
import {
  PG_INT4_MAX,
  requireV3ChannelEditAccess,
  requireV3ChannelViewAccess,
} from '@/server-actions/v3/internal/channelAccess';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import {
  buildRockChannelSnapshot,
  fetchRockChannelState,
  readRockFieldValue,
  type RockChannelState,
} from '@/server-actions/v3/internal/rockChannelState';
import {
  appendChannelChanges,
  fetchChannelChangeLog,
  fetchChannelCurrentRevision,
  fetchChannelVersionHistory,
  fetchLatestRecordedFieldValues,
} from '@/server-actions/v3/internal/storeRepository';
import { withSectionSummaries } from '@/server-actions/v3/plan/sectionSummaries';
import { entriesForReader, isRestrictedChangeFieldKey, snapshotForViewer } from '@/lib/v3/store/redaction';

const log = serverLog('v3ChangeLog');

const ChangeEntryInputSchema = z.object({
  itemId: z.number().int().positive().max(PG_INT4_MAX).nullable().optional(),
  fieldKey: z.string().trim().min(1, 'Field key is required'),
  beforeValue: z.string().nullable().optional(),
  afterValue: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
  itemLabel: z.string().nullable().optional(),
});

const RecordChangesInputSchema = z.object({
  channelId: z.number().int().positive('Channel id must be a positive integer').max(PG_INT4_MAX),
  entries: z.array(ChangeEntryInputSchema).min(1, 'At least one change entry is required').max(500),
  snapshot: z.record(z.unknown()).nullable().optional(),
  snapshotSummary: z.string().max(500).nullable().optional(),
});

const ChangeLogQueryOptionsSchema = z
  .object({
    limit: z.number().int().min(1).max(500).optional(),
    sinceRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    before: z
      .object({
        revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
        entryIndex: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      })
      .strict()
      .optional(),
  })
  .optional();

const VersionHistoryQueryOptionsSchema = z
  .object({
    limit: z.number().int().min(1).max(200).optional(),
  })
  .optional();

export interface V3ChangeLogQueryOptions {
  limit?: number;
  sinceRevision?: number;
  /** Older-page cursor: the last entry of the previous page. */
  before?: { revision: number; entryIndex: number };
}

export interface V3RecordChangesInput {
  channelId: number;
  /**
   * Which item fields changed. Each `afterValue` must equal what Rock now holds for that item and
   * field (empty for a deleted item). Caller `beforeValue`, `summary` and `itemLabel` are ignored.
   */
  entries: V3ChangeEntryInput[];
  /** Any non-null value asks for a version snapshot, which the server builds from Rock. */
  snapshot?: Record<string, unknown> | null;
  /** Ignored: free text could carry restricted notes. */
  snapshotSummary?: string | null;
}

const ENTRY_MISMATCH_ERROR = 'Change entries do not match the saved runsheet.';

/**
 * Rebuilds caller entries from trusted sources: the after value from Rock, the before value from the
 * last recorded value for that field, the label from Rock's title. Null when any entry names a
 * field Rock does not hold or a value Rock does not have, so a caller cannot store arbitrary text.
 */
function rebuildEntriesFromRock(
  entries: V3ChangeEntryInput[],
  state: RockChannelState,
  recorded: Map<string, string | null>,
): V3ChangeEntryInput[] | null {
  const rebuilt: V3ChangeEntryInput[] = [];
  for (const entry of entries) {
    const fieldKey = entry.fieldKey.trim();
    if (isRestrictedChangeFieldKey(fieldKey)) {
      // Stored without values and with the fixed summary, so there is nothing to verify.
      rebuilt.push({ itemId: entry.itemId ?? null, fieldKey });
      continue;
    }
    if (typeof entry.itemId !== 'number') return null;
    const item = state.get(entry.itemId);
    const recordedKey = `${entry.itemId}:${fieldKey}`;
    let afterValue: string | null;
    if (!item) {
      // Deleted item: Rock no longer holds it, so the field must already be in recorded history.
      if ((entry.afterValue ?? '') !== '' || !recorded.has(recordedKey)) return null;
      afterValue = null;
    } else {
      const rockValue = readRockFieldValue(item, fieldKey);
      if (rockValue === null || (entry.afterValue ?? '') !== rockValue) return null;
      afterValue = rockValue;
    }
    const beforeValue = recorded.get(recordedKey) ?? null;
    // A replayed entry Rock already matched in history is not a change.
    if (recorded.has(recordedKey) && beforeValue === afterValue) continue;
    rebuilt.push({
      itemId: entry.itemId,
      fieldKey,
      beforeValue,
      afterValue,
      itemLabel: item?.title ?? null,
    });
  }
  return rebuilt;
}

/**
 * Records change log entries (and an optional version snapshot) for a runsheet channel. Entry
 * values, labels and the snapshot come from Rock and earlier recorded history, never from the
 * caller's text (see `V3RecordChangesInput`).
 * Requires runsheet edit access via `assertRunsheetEditAccess`.
 * When the V3 store is not configured, returns an explicit unavailable state without throwing.
 */
export async function v3RecordChanges(input: V3RecordChangesInput): Promise<V3RecordChangesResult> {
  const parsed = RecordChangesInputSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, available: false, error: 'Invalid change log input.' };
  }

  const access = await requireV3ChannelEditAccess(parsed.data.channelId);
  if (!access.allowed) {
    return { success: false, available: false, error: access.error };
  }

  const config = getV3StoreConfig();
  if (!config) {
    return {
      success: true,
      available: false,
      reason: 'unconfigured',
      revision: null,
      entries: [],
    };
  }

  try {
    const channelId = parsed.data.channelId;
    const itemIds = parsed.data.entries.flatMap((entry) => (typeof entry.itemId === 'number' ? [entry.itemId] : []));
    const [state, recorded] = await Promise.all([
      fetchRockChannelState(channelId),
      fetchLatestRecordedFieldValues(config, channelId, itemIds),
    ]);
    const entries = rebuildEntriesFromRock(parsed.data.entries, state, recorded);
    if (!entries) {
      return { success: false, available: true, error: ENTRY_MISMATCH_ERROR };
    }
    if (entries.length === 0) {
      return { success: true, available: true, revision: null, entries: [] };
    }
    const result = await appendChannelChanges(config, {
      channelId,
      actor: access.actor,
      entries: await withSectionSummaries(channelId, entries),
      snapshot: parsed.data.snapshot != null ? buildRockChannelSnapshot(state) : null,
      snapshotSummary: null,
    });
    return {
      success: true,
      available: true,
      revision: result.revision,
      entries: result.entries,
    };
  } catch (error) {
    log.error('Failed to record V3 change log entries:', error instanceof Error ? error.message : error);
    return { success: false, available: true, error: 'Failed to record change log entries.' };
  }
}

/**
 * Reads the change log for a runsheet channel in reverse revision order.
 * `before` is an older-page cursor: only entries strictly older than that (revision, entryIndex)
 * pair are read, so a reader passes the last entry of a full page to continue, even within a revision.
 * Requires runsheet view access to the channel, with the channel name read live: version history, Copy
 * Changes and opening a service call this. The timer's own read is `v3PollChannel`. Grow schedules come
 * from the cache, since a client without `v3PollChannel` still polls this.
 * When the V3 store is not configured, returns an explicit unavailable state.
 */
export async function v3GetChangeLog(
  channelId: number,
  options?: V3ChangeLogQueryOptions,
): Promise<V3GetChangeLogResult> {
  const parsedOptions = ChangeLogQueryOptionsSchema.safeParse(options);
  if (!parsedOptions.success) {
    return { success: false, available: false, error: 'Invalid change log query options.' };
  }

  const access = await requireV3ChannelViewAccess(channelId, { cachedGrowSchedules: true });
  if (!access.allowed) {
    return { success: false, available: false, error: access.error };
  }

  const config = getV3StoreConfig();
  if (!config) {
    return {
      success: true,
      available: false,
      reason: 'unconfigured',
      currentRevision: 0,
      entries: [],
    };
  }

  try {
    const [currentRevision, entries] = await Promise.all([
      fetchChannelCurrentRevision(config, channelId),
      fetchChannelChangeLog(config, channelId, parsedOptions.data),
    ]);
    return {
      success: true,
      available: true,
      currentRevision,
      entries: entriesForReader(entries, access.canEdit),
    };
  } catch (error) {
    log.error('Failed to fetch V3 change log:', error instanceof Error ? error.message : error);
    return { success: false, available: true, error: 'Failed to load change history.' };
  }
}

/**
 * Reads saved version snapshots for a runsheet channel in reverse revision order.
 * Requires runsheet view access to the channel.
 * When the V3 store is not configured, returns an explicit unavailable state.
 */
export async function v3GetVersionHistory(
  channelId: number,
  options?: { limit?: number },
): Promise<V3GetVersionHistoryResult> {
  const parsedOptions = VersionHistoryQueryOptionsSchema.safeParse(options);
  if (!parsedOptions.success) {
    return { success: false, available: false, error: 'Invalid version history query options.' };
  }

  const access = await requireV3ChannelViewAccess(channelId);
  if (!access.allowed) {
    return { success: false, available: false, error: access.error };
  }

  const config = getV3StoreConfig();
  if (!config) {
    return {
      success: true,
      available: false,
      reason: 'unconfigured',
      currentRevision: 0,
      snapshots: [],
    };
  }

  try {
    const [currentRevision, snapshots] = await Promise.all([
      fetchChannelCurrentRevision(config, channelId),
      fetchChannelVersionHistory(config, channelId, parsedOptions.data),
    ]);
    return {
      success: true,
      available: true,
      currentRevision,
      // What an apply-point holds is read on the server by a restore, and sent to nobody before one.
      snapshots: snapshots
        .map((s) => ('activities' in s.snapshot ? { ...s, snapshot: {} } : s))
        .map((s) => (access.canEdit ? s : snapshotForViewer(s))),
    };
  } catch (error) {
    log.error('Failed to fetch V3 version history:', error instanceof Error ? error.message : error);
    return { success: false, available: true, error: 'Failed to load version history.' };
  }
}
