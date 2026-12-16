import type {
  V3AwarenessActionResult,
  V3ChangeLogEntry,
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
  /**
   * Every change log entry newer than `sinceRevision`, newest first (`v3GetChangeLog`, paged).
   * With `wanted`, older pages stop once an entry fails it (the rest would be discarded).
   */
  getChanges(
    channelId: number,
    sinceRevision: number,
    wanted?: (entry: V3ChangeLogEntry) => boolean,
  ): Promise<V3GetChangeLogResult>;
  /** Presence heartbeat; returns the caller's entry and everyone active (`v3HeartbeatPresence`). */
  heartbeat(input: { channelId: number; mode: V3PresenceMode; editingItemId: number | null }): Promise<V3PresenceActionResult>;
  /**
   * One poll tick in one request: the heartbeat and the changes after `sinceRevision`
   * (`v3PollChannel`, at most one page). Optional: without it a tick is `heartbeat` plus `getChanges`.
   */
  poll?(input: {
    channelId: number;
    mode: V3PresenceMode;
    editingItemId: number | null;
    sinceRevision: number;
  }): Promise<{ presence: V3PresenceActionResult; changes: V3GetChangeLogResult }>;
  /** Moves the caller's seen marker to `revision` (`v3MarkChannelSeen`). */
  markSeen(input: { channelId: number; revision: number }): Promise<V3SeenMarkerActionResult>;
  /** Drops the caller's presence (`v3LeavePresence`). */
  leave(channelId: number): Promise<V3PresenceActionResult>;
}
