import type { ActivitySnapshot } from '@/lib/v3/plan/types';

export type V3StoreUnavailableReason = 'unconfigured';

export interface V3StoreActor {
  personId: number;
  displayName: string;
}

export interface V3StoreConfig {
  /** Normalized base URL without trailing slash (e.g. `https://xyz.supabase.co`). */
  url: string;
  /** Supabase service role key (server-only). */
  serviceRoleKey: string;
  /** Normalized SQL identifier prefix ending with `_` (e.g. `runsheet_v3_`). */
  tablePrefix: string;
}

export interface V3StoreTableNames {
  channelRevisions: string;
  changeLog: string;
  versionSnapshots: string;
  seenMarkers: string;
  presence: string;
  appendChangesRpc: string;
}

export interface V3ChangeEntryInput {
  itemId?: number | null;
  fieldKey: string;
  beforeValue?: string | null;
  afterValue?: string | null;
  summary?: string | null;
  /** Optional item label used only to build a default human summary when `summary` is omitted. */
  itemLabel?: string | null;
}

export interface V3SanitizedChangeEntry {
  itemId: number | null;
  fieldKey: string;
  beforeValue: string | null;
  afterValue: string | null;
  summary: string;
}

export interface V3ChangeLogEntry {
  id: number;
  channelId: number;
  revision: number;
  entryIndex: number;
  actorPersonId: number;
  actorDisplayName: string;
  changedAt: string;
  itemId: number | null;
  fieldKey: string;
  beforeValue: string | null;
  afterValue: string | null;
  summary: string;
}

export interface V3VersionSnapshot {
  id: number;
  channelId: number;
  revision: number;
  actorPersonId: number;
  actorDisplayName: string;
  createdAt: string;
  summary: string;
  snapshot: Record<string, unknown>;
}

/** The snapshot of a revision recorded before changes from another service: what is about to be deleted. */
export type V3ApplyPointSnapshot = {
  activities: Array<ActivitySnapshot & { itemId: number }>;
};

export interface V3SeenMarker {
  channelId: number;
  personId: number;
  displayName: string;
  lastSeenRevision: number;
  seenAt: string;
}

export type V3PresenceMode = 'viewing' | 'editing';

export interface V3PresenceEntry {
  channelId: number;
  personId: number;
  displayName: string;
  mode: V3PresenceMode;
  editingItemId: number | null;
  lastHeartbeatAt: string;
  expiresAt: string;
}

export interface V3ChannelAwareness {
  channelId: number;
  currentRevision: number;
  activeUsers: V3PresenceEntry[];
  seenMarker: V3SeenMarker | null;
  seenMarkers: V3SeenMarker[];
  hasUnseenChanges: boolean;
}

export interface V3RecordChangesResult {
  success: boolean;
  available: boolean;
  reason?: V3StoreUnavailableReason;
  error?: string;
  revision?: number | null;
  entries?: V3ChangeLogEntry[];
}

export interface V3GetChangeLogResult {
  success: boolean;
  available: boolean;
  reason?: V3StoreUnavailableReason;
  error?: string;
  currentRevision?: number;
  entries?: V3ChangeLogEntry[];
}

export interface V3GetVersionHistoryResult {
  success: boolean;
  available: boolean;
  reason?: V3StoreUnavailableReason;
  error?: string;
  currentRevision?: number;
  snapshots?: V3VersionSnapshot[];
}

export interface V3PresenceActionResult {
  success: boolean;
  available: boolean;
  reason?: V3StoreUnavailableReason;
  error?: string;
  entry?: V3PresenceEntry | null;
  activeUsers?: V3PresenceEntry[];
}

export interface V3SeenMarkerActionResult {
  success: boolean;
  available: boolean;
  reason?: V3StoreUnavailableReason;
  error?: string;
  seenMarker?: V3SeenMarker | null;
}

export interface V3AwarenessActionResult {
  success: boolean;
  available: boolean;
  reason?: V3StoreUnavailableReason;
  error?: string;
  awareness?: V3ChannelAwareness;
}
