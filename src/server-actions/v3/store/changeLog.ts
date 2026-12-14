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
  appendChannelChanges,
  fetchChannelChangeLog,
  fetchChannelCurrentRevision,
  fetchChannelVersionHistory,
} from '@/server-actions/v3/internal/storeRepository';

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
  entries: V3ChangeEntryInput[];
  snapshot?: Record<string, unknown> | null;
  snapshotSummary?: string | null;
}

/**
 * Records sanitized change log entries (and an optional version snapshot) for a runsheet channel.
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
    const result = await appendChannelChanges(config, {
      channelId: parsed.data.channelId,
      actor: access.actor,
      entries: parsed.data.entries,
      snapshot: parsed.data.snapshot ?? null,
      snapshotSummary: parsed.data.snapshotSummary ?? null,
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
 * Requires runsheet view access to the channel.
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
      entries,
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
      snapshots,
    };
  } catch (error) {
    log.error('Failed to fetch V3 version history:', error instanceof Error ? error.message : error);
    return { success: false, available: true, error: 'Failed to load version history.' };
  }
}
