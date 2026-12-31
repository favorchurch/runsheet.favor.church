import 'server-only';

import { serverLog } from '@/lib/serverLog';
import { RESET_MARK_FIELD_KEY, RESET_POINT_FIELD_KEY, type ResetRecord } from '@/lib/v3/reset/types';
import { stableText } from '@/lib/v3/reset/model';
import { sanitizeSnapshotWithRedactions } from '@/lib/v3/store/redaction';
import type { V3ChangeEntryInput, V3ChangeLogEntry, V3StoreActor, V3StoreConfig } from '@/lib/v3/store/types';
import { appendChannelChanges, fetchChannelEntriesOf, fetchRevisionSnapshot } from '@/server-actions/v3/internal/storeRepository';

const log = serverLog('v3Reset');

/** How an operation ended: its work is done, or it was given up before its first write. */
type Mark = 'done' | 'void';

export interface Operation {
  point: V3ChangeLogEntry;
  mark: Mark | null;
  record: ResetRecord;
}

function isRecord(value: Record<string, unknown> | null): boolean {
  return Array.isArray(value?.activities) && Array.isArray(value?.wanted) && (value.kind === 'reset' || value.kind === 'put-back');
}

/** The saved runsheet of one operation, or null when that revision is none. */
export async function readRecord(config: V3StoreConfig, channelId: number, revision: number): Promise<ResetRecord | null> {
  const snapshot = await fetchRevisionSnapshot(config, channelId, revision);
  return isRecord(snapshot) ? (snapshot as unknown as ResetRecord) : null;
}

/** The newest reset or put back that was not given up before its first write. */
export async function readLatestOperation(config: V3StoreConfig, channelId: number): Promise<Operation | null> {
  const entries = await fetchChannelEntriesOf(config, channelId, [RESET_POINT_FIELD_KEY, RESET_MARK_FIELD_KEY], 50);
  const marks = new Map(entries.filter((e) => e.fieldKey === RESET_MARK_FIELD_KEY).map((e) => [Number(e.afterValue), e.beforeValue as Mark]));
  const point = entries.find((e) => e.fieldKey === RESET_POINT_FIELD_KEY && marks.get(e.revision) !== 'void');
  if (!point) return null;
  const record = await readRecord(config, channelId, point.revision);
  if (!record) throw new Error(`The saved runsheet of revision ${point.revision} could not be read.`);
  return { point, mark: marks.get(point.revision) ?? null, record };
}

export async function markOperation(
  config: V3StoreConfig,
  channelId: number,
  actor: V3StoreActor,
  { revision, summary }: Pick<V3ChangeLogEntry, 'revision' | 'summary'>,
  mark: Mark,
): Promise<void> {
  try {
    await appendChannelChanges(config, {
      channelId,
      actor,
      entries: [{ itemId: null, fieldKey: RESET_MARK_FIELD_KEY, beforeValue: mark, afterValue: String(revision), summary }],
    });
  } catch (error) {
    log.warn('Could not note how a reset ended:', error instanceof Error ? error.message : error);
  }
}

/**
 * Saves the runsheet with its change-log entry in one call and reads it back. The revision only when
 * the store holds exactly what was sent: without it nothing may be written to Rock.
 */
export async function saveRecord(
  config: V3StoreConfig,
  channelId: number,
  actor: V3StoreActor,
  input: { requestKey: string; summary: string; record: ResetRecord; links: V3ChangeEntryInput[] },
): Promise<number | null> {
  const { record, summary } = input;
  if (sanitizeSnapshotWithRedactions(record).redacted) return null;
  let revision: number | null = null;
  try {
    ({ revision } = await appendChannelChanges(config, {
      channelId,
      actor,
      entries: [{ itemId: null, fieldKey: RESET_POINT_FIELD_KEY, afterValue: input.requestKey, summary }, ...input.links],
      snapshot: record as unknown as Record<string, unknown>,
      snapshotSummary: summary,
    }));
    if (revision === null) return null;
    const kept = await fetchRevisionSnapshot(config, channelId, revision);
    if (stableText(kept) === stableText(record)) return revision;
    log.warn('The saved runsheet did not read back as it was sent.', { channelId, revision });
  } catch (error) {
    log.warn('Could not save the runsheet before a reset:', error instanceof Error ? error.message : error);
  }
  if (revision !== null) await markOperation(config, channelId, actor, { revision, summary }, 'void');
  return null;
}
