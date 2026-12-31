import 'server-only';

import { buildV3StoreNames } from '@/lib/v3/store/config';
import { computePresenceExpiry, filterActivePresence } from '@/lib/v3/store/presence';
import {
  sanitizeChangeEntry,
  sanitizeSnapshotSummary,
  sanitizeSnapshotWithRedactions,
} from '@/lib/v3/store/redaction';
import type {
  V3ChangeEntryInput,
  V3ChangeLogEntry,
  V3PresenceEntry,
  V3PresenceMode,
  V3SeenMarker,
  V3StoreActor,
  V3StoreConfig,
  V3VersionSnapshot,
} from '@/lib/v3/store/types';
import { postgrestRequest } from './postgrestClient';

interface RawChangeLogRow {
  id: number | string;
  channel_id: number;
  revision: number | string;
  entry_index: number;
  actor_person_id: number;
  actor_display_name: string;
  changed_at: string;
  item_id: number | null;
  field_key: string;
  before_value: string | null;
  after_value: string | null;
  summary: string;
}

interface RawVersionSnapshotRow {
  id: number | string;
  channel_id: number;
  revision: number | string;
  actor_person_id: number;
  actor_display_name: string;
  created_at: string;
  summary: string;
  snapshot: Record<string, unknown>;
}

interface RawChannelRevisionRow {
  channel_id: number;
  current_revision: number | string;
  updated_at: string;
}

interface RawSeenMarkerRow {
  channel_id: number;
  person_id: number;
  display_name: string;
  last_seen_revision: number | string;
  seen_at: string;
}

interface RawPresenceRow {
  channel_id: number;
  person_id: number;
  display_name: string;
  mode: V3PresenceMode;
  editing_item_id: number | null;
  last_heartbeat_at: string;
  expires_at: string;
}

function toNumber(value: number | string): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : 0;
}

function asRowArray<T>(rows: T[] | null | undefined): T[] {
  return Array.isArray(rows) ? rows : [];
}

function clampQueryLimit(raw: number | undefined, fallback: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(Math.max(Math.trunc(raw), 1), max);
}

function mapChangeLogRow(row: RawChangeLogRow): V3ChangeLogEntry {
  return {
    id: toNumber(row.id),
    channelId: row.channel_id,
    revision: toNumber(row.revision),
    entryIndex: row.entry_index,
    actorPersonId: row.actor_person_id,
    actorDisplayName: row.actor_display_name,
    changedAt: row.changed_at,
    itemId: row.item_id ?? null,
    fieldKey: row.field_key,
    beforeValue: row.before_value ?? null,
    afterValue: row.after_value ?? null,
    summary: row.summary,
  };
}

function mapVersionSnapshotRow(row: RawVersionSnapshotRow): V3VersionSnapshot {
  return {
    id: toNumber(row.id),
    channelId: row.channel_id,
    revision: toNumber(row.revision),
    actorPersonId: row.actor_person_id,
    actorDisplayName: row.actor_display_name,
    createdAt: row.created_at,
    summary: row.summary,
    snapshot: row.snapshot ?? {},
  };
}

function mapSeenMarkerRow(row: RawSeenMarkerRow): V3SeenMarker {
  return {
    channelId: row.channel_id,
    personId: row.person_id,
    displayName: row.display_name,
    lastSeenRevision: toNumber(row.last_seen_revision),
    seenAt: row.seen_at,
  };
}

function mapPresenceRow(row: RawPresenceRow): V3PresenceEntry {
  return {
    channelId: row.channel_id,
    personId: row.person_id,
    displayName: row.display_name,
    mode: row.mode === 'editing' ? 'editing' : 'viewing',
    editingItemId: row.editing_item_id ?? null,
    lastHeartbeatAt: row.last_heartbeat_at,
    expiresAt: row.expires_at,
  };
}

/** True when the store would drop or shorten part of this version snapshot (redaction, its value limit). */
export function storeWouldAlter(snapshot: unknown): boolean {
  if (sanitizeSnapshotWithRedactions(snapshot).redacted) return true;
  const shortens = (value: unknown): boolean => {
    if (typeof value === 'string') return sanitizeChangeEntry({ fieldKey: 'value', beforeValue: value }).beforeValue !== value;
    return typeof value === 'object' && value !== null && Object.values(value).some(shortens);
  };
  return shortens(snapshot);
}

/**
 * Atomically appends one or more sanitized change log entries (and an optional sanitized
 * version snapshot) to the channel, allocating the next monotonic revision per channel.
 */
export async function appendChannelChanges(
  config: V3StoreConfig,
  params: {
    channelId: number;
    actor: V3StoreActor;
    entries: V3ChangeEntryInput[];
    snapshot?: Record<string, unknown> | null;
    snapshotSummary?: string | null;
  },
): Promise<{ revision: number | null; entries: V3ChangeLogEntry[] }> {
  if (params.entries.length === 0) {
    return { revision: null, entries: [] };
  }

  const names = buildV3StoreNames(config.tablePrefix);
  const sanitizedEntries = params.entries.map((entry) => {
    const clean = sanitizeChangeEntry(entry);
    return {
      item_id: clean.itemId,
      field_key: clean.fieldKey,
      before_value: clean.beforeValue,
      after_value: clean.afterValue,
      summary: clean.summary,
    };
  });

  const { snapshot: sanitizedSnapshot, redacted } =
    params.snapshot != null
      ? sanitizeSnapshotWithRedactions(params.snapshot)
      : { snapshot: null, redacted: false };

  const rawRows = await postgrestRequest<RawChangeLogRow[] | null>(config, {
    method: 'POST',
    path: `rpc/${names.appendChangesRpc}`,
    body: {
      p_channel_id: params.channelId,
      p_actor_person_id: params.actor.personId,
      p_actor_display_name: params.actor.displayName,
      p_entries: sanitizedEntries,
      p_snapshot: sanitizedSnapshot,
      p_snapshot_summary: sanitizeSnapshotSummary(params.snapshotSummary, params.entries, redacted),
    },
  });

  const mapped = asRowArray(rawRows)
    .map(mapChangeLogRow)
    .sort((a, b) => a.revision - b.revision || a.entryIndex - b.entryIndex);

  const revision = mapped.length > 0 ? mapped[mapped.length - 1].revision : null;
  return { revision, entries: mapped };
}

export async function fetchChannelCurrentRevision(
  config: V3StoreConfig,
  channelId: number,
): Promise<number> {
  const names = buildV3StoreNames(config.tablePrefix);
  const rows = asRowArray(
    await postgrestRequest<RawChannelRevisionRow[] | null>(config, {
      method: 'GET',
      path: names.channelRevisions,
      query: {
        channel_id: `eq.${channelId}`,
        select: 'channel_id,current_revision,updated_at',
        limit: 1,
      },
    }),
  );

  if (rows.length === 0) return 0;
  return toNumber(rows[0].current_revision);
}

/** Current revision per channel, in one read. A channel with no revision row is left out (revision 0). */
export async function fetchChannelsCurrentRevisions(config: V3StoreConfig, channelIds: number[]): Promise<Map<number, number>> {
  const revisions = new Map<number, number>();
  if (channelIds.length === 0) return revisions;
  const names = buildV3StoreNames(config.tablePrefix);
  const rows = asRowArray(
    await postgrestRequest<RawChannelRevisionRow[] | null>(config, {
      method: 'GET',
      path: names.channelRevisions,
      query: {
        channel_id: `in.(${channelIds.join(',')})`,
        select: 'channel_id,current_revision,updated_at',
      },
    }),
  );
  for (const row of rows) revisions.set(Number(row.channel_id), toNumber(row.current_revision));
  return revisions;
}

export async function fetchChannelChangeLog(
  config: V3StoreConfig,
  channelId: number,
  options?: { limit?: number; sinceRevision?: number; before?: { revision: number; entryIndex: number } },
): Promise<V3ChangeLogEntry[]> {
  const names = buildV3StoreNames(config.tablePrefix);
  const limit = clampQueryLimit(options?.limit, 100, 500);
  const query: Record<string, string | number | undefined> = {
    channel_id: `eq.${channelId}`,
    order: 'revision.desc,entry_index.desc',
    limit,
  };

  if (
    options?.sinceRevision !== undefined &&
    Number.isSafeInteger(options.sinceRevision) &&
    options.sinceRevision >= 0
  ) {
    query.revision = `gt.${options.sinceRevision}`;
  }

  const before = options?.before;
  if (before && Number.isSafeInteger(before.revision) && Number.isSafeInteger(before.entryIndex)) {
    // Strictly older than the cursor in (revision, entry_index) order; ANDed with `revision` above.
    query.or = `(revision.lt.${before.revision},and(revision.eq.${before.revision},entry_index.lt.${before.entryIndex}))`;
  }

  const rows = await postgrestRequest<RawChangeLogRow[] | null>(config, {
    method: 'GET',
    path: names.changeLog,
    query,
  });

  return asRowArray(rows)
    .map(mapChangeLogRow)
    .sort((a, b) => b.revision - a.revision || b.entryIndex - a.entryIndex);
}

/** The newest entries of these kinds on a channel, newest first. */
export async function fetchChannelEntriesOf(
  config: V3StoreConfig,
  channelId: number,
  fieldKeys: readonly string[],
  limit: number,
): Promise<V3ChangeLogEntry[]> {
  const rows = await postgrestRequest<RawChangeLogRow[] | null>(config, {
    method: 'GET',
    path: buildV3StoreNames(config.tablePrefix).changeLog,
    query: {
      channel_id: `eq.${channelId}`,
      field_key: `in.(${fieldKeys.join(',')})`,
      order: 'revision.desc,entry_index.desc',
      limit,
    },
  });
  return asRowArray(rows).map(mapChangeLogRow);
}

/** The snapshot stored with one revision, or null when there is none. */
export async function fetchRevisionSnapshot(config: V3StoreConfig, channelId: number, revision: number): Promise<Record<string, unknown> | null> {
  const rows = await postgrestRequest<Array<Pick<RawVersionSnapshotRow, 'revision' | 'snapshot'>> | null>(config, {
    method: 'GET',
    path: buildV3StoreNames(config.tablePrefix).versionSnapshots,
    query: { channel_id: `eq.${channelId}`, revision: `in.(${revision})`, select: 'revision,snapshot' },
  });
  return asRowArray(rows).find((row) => Number(row.revision) === revision)?.snapshot ?? null;
}

/**
 * The most recently recorded `after_value` per `(itemId, fieldKey)` for the given items, keyed
 * `${itemId}:${fieldKey}`. Recorded values were checked against Rock when written, so they are
 * the trusted "before" for a later change that Rock alone can no longer show.
 */
export async function fetchLatestRecordedFieldValues(
  config: V3StoreConfig,
  channelId: number,
  itemIds: number[],
): Promise<Map<string, string | null>> {
  const latest = new Map<string, string | null>();
  const ids = [...new Set(itemIds)].filter((id) => Number.isSafeInteger(id) && id > 0);
  if (ids.length === 0) return latest;

  const names = buildV3StoreNames(config.tablePrefix);
  const rows = await postgrestRequest<Pick<RawChangeLogRow, 'item_id' | 'field_key' | 'after_value'>[] | null>(
    config,
    {
      method: 'GET',
      path: names.changeLog,
      query: {
        channel_id: `eq.${channelId}`,
        item_id: `in.(${ids.join(',')})`,
        select: 'item_id,field_key,after_value',
        order: 'revision.desc,entry_index.desc',
        limit: 5000,
      },
    },
  );
  for (const row of asRowArray(rows)) {
    const key = `${row.item_id}:${row.field_key}`;
    if (!latest.has(key)) latest.set(key, row.after_value ?? null);
  }
  return latest;
}

export async function fetchChannelVersionHistory(
  config: V3StoreConfig,
  channelId: number,
  options?: { limit?: number },
): Promise<V3VersionSnapshot[]> {
  const names = buildV3StoreNames(config.tablePrefix);
  const limit = clampQueryLimit(options?.limit, 50, 200);
  const rows = await postgrestRequest<RawVersionSnapshotRow[] | null>(config, {
    method: 'GET',
    path: names.versionSnapshots,
    query: {
      channel_id: `eq.${channelId}`,
      order: 'revision.desc',
      limit,
    },
  });

  return asRowArray(rows)
    .map(mapVersionSnapshotRow)
    .sort((a, b) => b.revision - a.revision);
}

export async function upsertChannelSeenMarker(
  config: V3StoreConfig,
  params: {
    channelId: number;
    actor: V3StoreActor;
    lastSeenRevision: number;
    nowMs?: number;
  },
): Promise<V3SeenMarker> {
  const names = buildV3StoreNames(config.tablePrefix);
  const seenAt = new Date(params.nowMs ?? Date.now()).toISOString();

  const rows = asRowArray(
    await postgrestRequest<RawSeenMarkerRow[] | null>(config, {
      method: 'POST',
      path: names.seenMarkers,
      query: {
        on_conflict: 'channel_id,person_id',
      },
      prefer: 'resolution=merge-duplicates,return=representation',
      body: [
        {
          channel_id: params.channelId,
          person_id: params.actor.personId,
          display_name: params.actor.displayName,
          last_seen_revision: params.lastSeenRevision,
          seen_at: seenAt,
        },
      ],
    }),
  );

  if (rows.length > 0) {
    return mapSeenMarkerRow(rows[0]);
  }

  return {
    channelId: params.channelId,
    personId: params.actor.personId,
    displayName: params.actor.displayName,
    lastSeenRevision: params.lastSeenRevision,
    seenAt,
  };
}

export async function fetchChannelSeenMarker(
  config: V3StoreConfig,
  channelId: number,
  personId: number,
): Promise<V3SeenMarker | null> {
  const names = buildV3StoreNames(config.tablePrefix);
  const rows = asRowArray(
    await postgrestRequest<RawSeenMarkerRow[] | null>(config, {
      method: 'GET',
      path: names.seenMarkers,
      query: {
        channel_id: `eq.${channelId}`,
        person_id: `eq.${personId}`,
        limit: 1,
      },
    }),
  );

  if (rows.length === 0) return null;
  return mapSeenMarkerRow(rows[0]);
}

/** One person's seen marker on each of the channels, in one read. */
export async function fetchPersonSeenMarkers(
  config: V3StoreConfig,
  channelIds: number[],
  personId: number,
): Promise<Map<number, V3SeenMarker>> {
  const markers = new Map<number, V3SeenMarker>();
  if (channelIds.length === 0) return markers;
  const names = buildV3StoreNames(config.tablePrefix);
  const rows = asRowArray(
    await postgrestRequest<RawSeenMarkerRow[] | null>(config, {
      method: 'GET',
      path: names.seenMarkers,
      query: {
        channel_id: `in.(${channelIds.join(',')})`,
        person_id: `eq.${personId}`,
      },
    }),
  );
  for (const row of rows) markers.set(Number(row.channel_id), mapSeenMarkerRow(row));
  return markers;
}

export async function fetchChannelSeenMarkers(
  config: V3StoreConfig,
  channelId: number,
): Promise<V3SeenMarker[]> {
  const names = buildV3StoreNames(config.tablePrefix);
  const rows = await postgrestRequest<RawSeenMarkerRow[] | null>(config, {
    method: 'GET',
    path: names.seenMarkers,
    query: {
      channel_id: `eq.${channelId}`,
      order: 'seen_at.desc',
    },
  });

  return asRowArray(rows).map(mapSeenMarkerRow);
}

export async function upsertChannelPresence(
  config: V3StoreConfig,
  params: {
    channelId: number;
    actor: V3StoreActor;
    mode: V3PresenceMode;
    editingItemId?: number | null;
    nowMs?: number;
  },
): Promise<V3PresenceEntry> {
  const names = buildV3StoreNames(config.tablePrefix);
  const nowMs = params.nowMs ?? Date.now();
  const lastHeartbeatAt = new Date(nowMs).toISOString();
  const expiresAt = computePresenceExpiry(nowMs);
  const editingItemId =
    params.mode === 'editing' &&
    typeof params.editingItemId === 'number' &&
    Number.isSafeInteger(params.editingItemId) &&
    params.editingItemId > 0
      ? params.editingItemId
      : null;

  const rows = asRowArray(
    await postgrestRequest<RawPresenceRow[] | null>(config, {
      method: 'POST',
      path: names.presence,
      query: {
        on_conflict: 'channel_id,person_id',
      },
      prefer: 'resolution=merge-duplicates,return=representation',
      body: [
        {
          channel_id: params.channelId,
          person_id: params.actor.personId,
          display_name: params.actor.displayName,
          mode: params.mode,
          editing_item_id: editingItemId,
          last_heartbeat_at: lastHeartbeatAt,
          expires_at: expiresAt,
        },
      ],
    }),
  );

  if (rows.length > 0) {
    return mapPresenceRow(rows[0]);
  }

  return {
    channelId: params.channelId,
    personId: params.actor.personId,
    displayName: params.actor.displayName,
    mode: params.mode,
    editingItemId,
    lastHeartbeatAt,
    expiresAt,
  };
}

export async function deleteChannelPresence(
  config: V3StoreConfig,
  channelId: number,
  personId: number,
): Promise<void> {
  const names = buildV3StoreNames(config.tablePrefix);
  await postgrestRequest<null>(config, {
    method: 'DELETE',
    path: names.presence,
    query: {
      channel_id: `eq.${channelId}`,
      person_id: `eq.${personId}`,
    },
  });
}

export async function fetchActiveChannelPresence(
  config: V3StoreConfig,
  channelId: number,
  nowMs: number = Date.now(),
): Promise<V3PresenceEntry[]> {
  const names = buildV3StoreNames(config.tablePrefix);
  const nowIso = new Date(nowMs).toISOString();

  const rows = await postgrestRequest<RawPresenceRow[] | null>(config, {
    method: 'GET',
    path: names.presence,
    query: {
      channel_id: `eq.${channelId}`,
      expires_at: `gt.${nowIso}`,
      order: 'last_heartbeat_at.desc',
    },
  });

  return filterActivePresence(asRowArray(rows).map(mapPresenceRow), nowMs);
}
