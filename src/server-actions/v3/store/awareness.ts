'use server';

import { z } from 'zod';
import { serverLog } from '@/lib/serverLog';
import type {
  V3AwarenessActionResult,
  V3PresenceActionResult,
  V3PresenceMode,
  V3SeenMarkerActionResult,
} from '@/lib/v3/store/types';
import { PG_INT4_MAX, requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import {
  deleteChannelPresence,
  fetchActiveChannelPresence,
  fetchChannelCurrentRevision,
  fetchChannelSeenMarker,
  fetchChannelSeenMarkers,
  upsertChannelPresence,
  upsertChannelSeenMarker,
} from '@/server-actions/v3/internal/storeRepository';

const log = serverLog('v3Awareness');

const HeartbeatInputSchema = z.object({
  channelId: z.number().int().positive('Channel id must be a positive integer').max(PG_INT4_MAX),
  mode: z.enum(['viewing', 'editing']).optional().default('viewing'),
  editingItemId: z.number().int().positive().max(PG_INT4_MAX).nullable().optional(),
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

export interface V3MarkChannelSeenInput {
  channelId: number;
  revision?: number;
}

/**
 * Records a presence heartbeat for the signed-in user on a runsheet channel (45s TTL)
 * and returns the current active presence list.
 * Non-editors are clamped to `mode: 'viewing'`.
 * The client calls this on a repeating timer, so its access check reads Grow schedules from the cache.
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

  const effectiveMode: V3PresenceMode =
    parsed.data.mode === 'editing' && access.canEdit ? 'editing' : 'viewing';
  const effectiveEditingItemId = effectiveMode === 'editing' ? (parsed.data.editingItemId ?? null) : null;

  try {
    const nowMs = Date.now();
    const entry = await upsertChannelPresence(config, {
      channelId: parsed.data.channelId,
      actor: access.actor,
      mode: effectiveMode,
      editingItemId: effectiveEditingItemId,
      nowMs,
    });
    const activeUsers = await fetchActiveChannelPresence(config, parsed.data.channelId, nowMs);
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
    const hasUnseenChanges = currentRevision > (seenMarker?.lastSeenRevision ?? 0);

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
