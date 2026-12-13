import type {
  V3AwarenessActionResult,
  V3GetChangeLogResult,
  V3PresenceActionResult,
  V3PresenceMode,
  V3SeenMarkerActionResult,
} from '@/lib/v3/store/types';

/**
 * The V3 store reads and writes change awareness uses. The real route binds the store server
 * actions (each authorizes the caller on the server); fixtures and tests pass stand-ins.
 */
export interface AwarenessClient {
  /** Current revision and the caller's seen marker (`v3GetChannelAwareness`). */
  getAwareness(channelId: number): Promise<V3AwarenessActionResult>;
  /** Change log entries newer than `sinceRevision`, newest first (`v3GetChangeLog`). */
  getChanges(channelId: number, sinceRevision: number): Promise<V3GetChangeLogResult>;
  /** Presence heartbeat; returns the caller's entry and everyone active (`v3HeartbeatPresence`). */
  heartbeat(input: { channelId: number; mode: V3PresenceMode; editingItemId: number | null }): Promise<V3PresenceActionResult>;
  /** Moves the caller's seen marker to `revision` (`v3MarkChannelSeen`). */
  markSeen(input: { channelId: number; revision: number }): Promise<V3SeenMarkerActionResult>;
  /** Drops the caller's presence (`v3LeavePresence`). */
  leave(channelId: number): Promise<V3PresenceActionResult>;
}
