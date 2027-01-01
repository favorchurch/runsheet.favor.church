'use server';

import { z } from 'zod';
import { serverLog } from '@/lib/serverLog';
import { CHANGE_LOG_PAGE } from '@/v3/awareness/changeLogPages';
import type {
  V3AwarenessActionResult,
  V3GetChangeLogResult,
  V3PresenceActionResult,
  V3PresenceMode,
  V3SeenMarkerActionResult,
} from '@/lib/v3/store/types';
import {
  PG_INT4_MAX,
  POLL_ACCESS,
  requireV3ChannelViewAccess,
  type V3ChannelAccessResult,
} from '@/server-actions/v3/internal/channelAccess';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import type { V3StoreConfig } from '@/lib/v3/store/types';
import { MAX_APPLY_CHANGES } from '@/lib/v3/apply/types';
import { isApplyRecord } from '@/v3/awareness/model';
import {
  deleteChannelPresence,
  fetchActiveChannelPresence,
  fetchChannelChangeLog,
  fetchChannelCurrentRevision,
  fetchChannelSeenMarker,
  fetchChannelSeenMarkers,
  upsertChannelPresence,
  upsertChannelSeenMarker,
} from '@/server-actions/v3/internal/storeRepository';
import { entriesForReader } from '@/lib/v3/store/redaction';

const log = serverLog('v3Awareness');

const HeartbeatInputSchema = z.object({
  channelId: z.number().int().positive('Channel id must be a positive integer').max(PG_INT4_MAX),
  mode: z.enum(['viewing', 'editing']).optional().default('viewing'),
  editingItemId: z.number().int().positive().max(PG_INT4_MAX).nullable().optional(),
});

const PollInputSchema = HeartbeatInputSchema.extend({
  sinceRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

const MarkSeenInputSchema = z.object({
  channelId: z.number().int().positive('Channel id must be a positive integer').max(PG_INT4_MAX),
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
});

export interface V3HeartbeatPresenceInput {
  channelId: number;
  mode?: V3PresenceMode;
  editingItemId?: number | null;
}

export interface V3PollChannelInput extends V3HeartbeatPresenceInput {
  /** The newest revision the client has; changes after it are returned. */
  sinceRevision: number;
}

export interface V3PollChannelResult {
  /** As `v3HeartbeatPresence` returns it. */
  presence: V3PresenceActionResult;
  /** As `v3GetChangeLog` returns it, at most CHANGE_LOG_PAGE entries, newest first. */
  changes: V3GetChangeLogResult;
}

export interface V3MarkChannelSeenInput {
  channelId: number;
  revision?: number;
}

type AllowedAccess = Extract<V3ChannelAccessResult, { allowed: true }>;

/** Writes the caller's heartbeat (editing only for editors) and reads who is on the channel now. */
async function recordHeartbeat(
  config: V3StoreConfig,
  access: AllowedAccess,
  input: z.infer<typeof HeartbeatInputSchema>,
): Promise<V3PresenceActionResult> {
  const effectiveMode: V3PresenceMode = input.mode === 'editing' && access.canEdit ? 'editing' : 'viewing';
  const effectiveEditingItemId = effectiveMode === 'editing' ? (input.editingItemId ?? null) : null;

  try {
    const nowMs = Date.now();
    const entry = await upsertChannelPresence(config, {
      channelId: input.channelId,
      actor: access.actor,
      mode: effectiveMode,
      editingItemId: effectiveEditingItemId,
      nowMs,
    });
    const activeUsers = await fetchActiveChannelPresence(config, input.channelId, nowMs);
    return {
      success: true,
      available: true,
      entry,
      activeUsers,
    };
  } catch (error) {
    log.error('Failed to record presence heartbeat:', error instanceof Error ? error.message : error);
    return { success: false, available: true, error: 'Failed to update presence.' };
  }
}

/**
 * Records a presence heartbeat for the signed-in user on a runsheet channel (45s TTL)
 * and returns the current active presence list.
 * Non-editors are clamped to `mode: 'viewing'`.
 * The client calls this when a service opens (and on its timer if it lacks `v3PollChannel`), so the
 * access check reads the channel name live and only the Grow schedules from the cache.
 */
export async function v3HeartbeatPresence(
  input: V3HeartbeatPresenceInput,
): Promise<V3PresenceActionResult> {
  const parsed = HeartbeatInputSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, available: false, error: 'Invalid presence heartbeat input.' };
  }

  const access = await requireV3ChannelViewAccess(parsed.data.channelId, { cachedGrowSchedules: true });
  if (!access.allowed) {
    return { success: false, available: false, error: access.error };
  }

  const config = getV3StoreConfig();
  if (!config) {
    return {
      success: true,
      available: false,
      reason: 'unconfigured',
      entry: null,
      activeUsers: [],
    };
  }

  return recordHeartbeat(config, access, parsed.data);
}

/**
 * One tick of an open service's poll: the presence heartbeat and the changes after
 * `sinceRevision`, behind a single access check. One server action per tick instead of two, so a
 * field save waits behind at most one poll (Next runs a client's server actions one at a time).
 * A full page of changes (CHANGE_LOG_PAGE) may not be all of them: the client then reads the rest
 * with `v3GetChangeLog`.
 */
export async function v3PollChannel(input: V3PollChannelInput): Promise<V3PollChannelResult> {
  const parsed = PollInputSchema.safeParse(input);
  if (!parsed.success) {
    const error = 'Invalid poll input.';
    return { presence: { success: false, available: false, error }, changes: { success: false, available: false, error } };
  }

  const access = await requireV3ChannelViewAccess(parsed.data.channelId, POLL_ACCESS);
  if (!access.allowed) {
    return {
      presence: { success: false, available: false, error: access.error },
      changes: { success: false, available: false, error: access.error },
    };
  }

  const config = getV3StoreConfig();
  if (!config) {
    return {
      presence: { success: true, available: false, reason: 'unconfigured', entry: null, activeUsers: [] },
      changes: { success: true, available: false, reason: 'unconfigured', currentRevision: 0, entries: [] },
    };
  }

  const readChanges = async (): Promise<V3GetChangeLogResult> => {
    try {
      const [currentRevision, entries] = await Promise.all([
        fetchChannelCurrentRevision(config, parsed.data.channelId),
        fetchChannelChangeLog(config, parsed.data.channelId, {
          sinceRevision: parsed.data.sinceRevision,
          limit: CHANGE_LOG_PAGE,
        }),
      ]);
      return { success: true, available: true, currentRevision, entries: entriesForReader(entries, access.canEdit) };
    } catch (error) {
      log.error('Failed to fetch V3 change log:', error instanceof Error ? error.message : error);
      return { success: false, available: true, error: 'Failed to load change history.' };
    }
  };

  const [presence, changes] = await Promise.all([recordHeartbeat(config, access, parsed.data), readChanges()]);
  return { presence, changes };
}

/**
 * Removes the signed-in user's presence entry from a runsheet channel.
 */
export async function v3LeavePresence(channelId: number): Promise<V3PresenceActionResult> {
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
      entry: null,
      activeUsers: [],
    };
  }

  try {
    await deleteChannelPresence(config, channelId, access.actor.personId);
    return { success: true, available: true, entry: null };
  } catch (error) {
    log.error('Failed to remove presence:', error instanceof Error ? error.message : error);
    return { success: false, available: true, error: 'Failed to leave presence.' };
  }
}

/**
 * Lists active presence entries on a runsheet channel (excluding entries expired > 45s).
 */
export async function v3GetPresence(channelId: number): Promise<V3PresenceActionResult> {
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
      activeUsers: [],
    };
  }

  try {
    const activeUsers = await fetchActiveChannelPresence(config, channelId, Date.now());
    return {
      success: true,
      available: true,
      activeUsers,
    };
  } catch (error) {
    log.error('Failed to fetch presence:', error instanceof Error ? error.message : error);
    return { success: false, available: true, error: 'Failed to load presence.' };
  }
}

/**
 * Updates the signed-in user's seen marker for a runsheet channel.
 * When `revision` is omitted, marks the channel's current revision as seen.
 */
export async function v3MarkChannelSeen(
  input: V3MarkChannelSeenInput,
): Promise<V3SeenMarkerActionResult> {
  const parsed = MarkSeenInputSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, available: false, error: 'Invalid seen marker input.' };
  }

  const access = await requireV3ChannelViewAccess(parsed.data.channelId);
  if (!access.allowed) {
    return { success: false, available: false, error: access.error };
  }

  const config = getV3StoreConfig();
  if (!config) {
    return {
      success: true,
      available: false,
      reason: 'unconfigured',
      seenMarker: null,
    };
  }

  try {
    const targetRevision =
      parsed.data.revision !== undefined
        ? parsed.data.revision
        : await fetchChannelCurrentRevision(config, parsed.data.channelId);

    const seenMarker = await upsertChannelSeenMarker(config, {
      channelId: parsed.data.channelId,
      actor: access.actor,
      lastSeenRevision: targetRevision,
    });

    return {
      success: true,
      available: true,
      seenMarker,
    };
  } catch (error) {
    log.error('Failed to mark channel seen:', error instanceof Error ? error.message : error);
    return { success: false, available: true, error: 'Failed to update seen marker.' };
  }
}

/**
 * Reads the signed-in user's seen marker for a runsheet channel.
 */
export async function v3GetSeenMarker(channelId: number): Promise<V3SeenMarkerActionResult> {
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
      seenMarker: null,
    };
  }

  try {
    const seenMarker = await fetchChannelSeenMarker(config, channelId, access.actor.personId);
    return {
      success: true,
      available: true,
      seenMarker,
    };
  } catch (error) {
    log.error('Failed to load seen marker:', error instanceof Error ? error.message : error);
    return { success: false, available: true, error: 'Failed to load seen marker.' };
  }
}

/**
 * How many of the newest changes are looked through for one that is not an apply's own record: a few,
 * and when all of those are records, enough to see past one apply-point and the origins beside it.
 */
const UNSEEN_LOOKBACKS = [10, MAX_APPLY_CHANGES + 2];

/**
 * Whether a change was saved after `seen`. A revision that only holds what an apply records before
 * writing (its way back, and where restored copies came from) is none. When the log cannot be read, a
 * newer revision counts.
 */
async function hasChangesSince(config: V3StoreConfig, channelId: number, current: number, seen: number): Promise<boolean> {
  if (current <= seen) return false;
  try {
    for (const limit of UNSEEN_LOOKBACKS) {
      const newer = await fetchChannelChangeLog(config, channelId, { sinceRevision: seen, limit });
      if (!newer.every(isApplyRecord)) return true;
      // Fewer than asked for is all of them. None at all leaves the newer revision unexplained.
      if (newer.length < limit) return newer.length === 0;
    }
    return true;
  } catch (error) {
    log.warn('Could not read the changes since the last visit:', error instanceof Error ? error.message : error);
    return true;
  }
}

/**
 * Loads combined awareness state (active presence, seen markers, current revision, unseen flag)
 * for a runsheet channel. Returns an explicit unavailable state when the store is not configured.
 */
export async function v3GetChannelAwareness(channelId: number): Promise<V3AwarenessActionResult> {
  // The client retries this on its timer while the first load keeps failing, so it reads Grow schedules cached.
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
    };
  }

  try {
    const nowMs = Date.now();
    const [currentRevision, activeUsers, seenMarkers] = await Promise.all([
      fetchChannelCurrentRevision(config, channelId),
      fetchActiveChannelPresence(config, channelId, nowMs),
      fetchChannelSeenMarkers(config, channelId),
    ]);

    const seenMarker =
      seenMarkers.find((marker) => marker.personId === access.actor.personId) ?? null;
    const hasUnseenChanges = await hasChangesSince(config, channelId, currentRevision, seenMarker?.lastSeenRevision ?? 0);

    return {
      success: true,
      available: true,
      awareness: {
        channelId,
        currentRevision,
        activeUsers,
        seenMarker,
        seenMarkers,
        hasUnseenChanges,
      },
    };
  } catch (error) {
    log.error('Failed to load channel awareness:', error instanceof Error ? error.message : error);
    return { success: false, available: true, error: 'Failed to load awareness state.' };
  }
}
