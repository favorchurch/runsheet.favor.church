import 'server-only';

import { createHash } from 'crypto';
import { serverLog } from '@/lib/serverLog';
import { RESET_MARK_FIELD_KEY, RESET_POINT_FIELD_KEY, type ResetRecord } from '@/lib/v3/reset/types';
import { stableText } from '@/lib/v3/reset/model';
import { sanitizeSnapshotWithRedactions } from '@/lib/v3/store/redaction';
import type { V3ChangeEntryInput, V3ChangeLogEntry, V3StoreActor, V3StoreConfig } from '@/lib/v3/store/types';
import { appendChannelChanges, fetchChannelEntriesOf, fetchRevisionSnapshot } from '@/server-actions/v3/internal/storeRepository';

const log = serverLog('v3Reset');

/**
 * How far an operation got. `begun` is noted before its first Rock write, so what others do to the runsheet is
 * never taken for its work. `differs`: a put back whose result was not the saved runsheet. `void`: given up with
 * nothing written.
 */
type Mark = 'begun' | 'done' | 'differs' | 'void';

export const hash = (value: unknown) => createHash('sha256').update(stableText(value)).digest('hex').slice(0, 32);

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

/**
 * The newest reset or put back that was not given up. One whose saved runsheet is not the one that was sent
 * has written nothing, as that is looked at before its first write, and counts as given up too.
 */
export async function readLatestOperation(config: V3StoreConfig, channelId: number): Promise<Operation | null> {
  const entries = await fetchChannelEntriesOf(config, channelId, [RESET_POINT_FIELD_KEY, RESET_MARK_FIELD_KEY], 50);
  const marks = new Map<number, Mark>();
  for (const e of entries) {
    // Newest first: the first one met is the latest.
    if (e.fieldKey === RESET_MARK_FIELD_KEY && !marks.has(Number(e.afterValue))) marks.set(Number(e.afterValue), e.beforeValue as Mark);
  }
  for (const point of entries) {
    const mark = marks.get(point.revision) ?? null;
    if (point.fieldKey !== RESET_POINT_FIELD_KEY || mark === 'void') continue;
    const record = await readRecord(config, channelId, point.revision);
    if (record && hash(record) === point.beforeValue) return { point, mark, record };
    if (mark) throw new Error(`The saved runsheet of revision ${point.revision} could not be read.`);
  }
  return null;
}

export async function markOperation(
  config: V3StoreConfig,
  channelId: number,
  actor: V3StoreActor,
  { revision, summary }: Pick<V3ChangeLogEntry, 'revision' | 'summary'>,
  mark: Mark,
): Promise<boolean> {
  try {
    await appendChannelChanges(config, {
      channelId,
      actor,
      entries: [{ itemId: null, fieldKey: RESET_MARK_FIELD_KEY, beforeValue: mark, afterValue: String(revision), summary }],
    });
    return true;
  } catch (error) {
    log.warn('Could not note how far a reset got:', error instanceof Error ? error.message : error);
    return false;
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
      entries: [{ itemId: null, fieldKey: RESET_POINT_FIELD_KEY, beforeValue: hash(record), afterValue: input.requestKey, summary }, ...input.links],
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
