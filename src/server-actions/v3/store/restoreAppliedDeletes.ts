'use server';

import { z } from 'zod';
import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import { htmlToPlainText } from '@/lib/richText';
import { serverLog } from '@/lib/serverLog';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import {
  gateEdit,
  readChannelRows,
  recordPlanChanges,
  runRestoreActivity,
  runSaveField,
  snapshotOf,
  type PlanWriteContext,
} from '@/server-actions/v3/plan/operations';
import type { ActivitySnapshot } from '@/lib/v3/plan/types';
import { ChannelIdSchema } from '@/server-actions/v3/plan/schemas';
import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import type { PreviewAppliedDeletesResult, RestoreAppliedDeletesResult } from '@/v3/history/types';
import { changedSinceDelete, findAppliedDeletes, isCopyOf, isHalfMade, type AppliedDelete } from './appliedDeletes';

const log = serverLog('v3AppliedDeletes');

const InputSchema = z.object({ channelId: ChannelIdSchema, revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) });

type Input = z.input<typeof InputSchema>;

/**
 * The edit gate comes first: a viewer never gets as far as the snapshots. A restore also asks the write check before it
 * reads them, so a caller who may not write is refused without any snapshot being read.
 */
async function read(input: Input, { writes = false }: { writes?: boolean } = {}) {
  const parsed = InputSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: 'Invalid restore request.' };
  const gate = await gateEdit(parsed.data.channelId);
  if (!gate.ok) return { ok: false as const, error: gate.failure.error };
  const refused = writes ? callerRefusal({ method: 'POST', path: '/ContentChannelItems' }) : null;
  if (refused) return { ok: false as const, error: refused };
  const config = getV3StoreConfig();
  if (!config) return { ok: false as const, error: 'Version history is not available.' };
  try {
    return { ok: true as const, ctx: gate.ctx, ...(await findAppliedDeletes(config, parsed.data.channelId, parsed.data.revision)) };
  } catch (error) {
    log.warn('Could not read what an apply deleted:', error instanceof Error ? error.message : error);
    return { ok: false as const, error: 'Could not check for deleted activities.' };
  }
}

/** Which activities restoring this version would recreate. Ids only: nothing from a snapshot. */
export async function previewAppliedDeletes(input: Input): Promise<PreviewAppliedDeletesResult> {
  const found = await read(input);
  if (!found.ok) return { success: false, error: found.error };
  return { success: true, comingBack: found.gone.map((item) => item.itemId), back: found.back };
}

/**
 * A copy an earlier attempt left half made keeps what that attempt saved, which may be another
 * version's values: this writes the chosen version's over them. Why it could not, or null.
 */
async function overwrite(ctx: PlanWriteContext, itemId: number, held: ActivitySnapshot, wanted: ActivitySnapshot): Promise<string | null> {
  for (const { fieldKey, beforeValue, afterValue } of changedSinceDelete({ deleted: held, snapshot: wanted }, itemId)) {
    const saved = await runSaveField(ctx, { itemId, field: fieldKey, baseValue: beforeValue ?? '', value: afterValue ?? '' });
    // A conflict is an edit made just now: it is left, as Restore leaves any field.
    if (saved.status === 'failed') return saved.error;
  }
  return null;
}

/**
 * Recreates one activity while holding its lock, so two people restoring at once make one: the second
 * finds the first one's copy. The new id, or why it did not come back.
 */
async function remake(ctx: PlanWriteContext, item: AppliedDelete, afterItemId: number | null): Promise<{ itemId: number } | { error: string }> {
  // One lock for the activity, whichever of its copies a caller is recreating.
  const release = await acquireFieldLock(ctx.channelId, item.family[0], 'apply-restore');
  if (!release) return { error: 'Someone else is restoring it.' };
  try {
    const rows = await readChannelRows(ctx.channelId);
    // Another version may have been restored since this call looked for what was gone.
    const there = rows.find((row) => isCopyOf(row, item.family, ctx.channelId) && !isHalfMade(row, item.marker));
    if (there) return { itemId: there.Id };
    const halfMade = rows.some((row) => isHalfMade(row, item.marker));
    const result = await runRestoreActivity(ctx, { ...item.snapshot, afterItemId }, item.marker);
    if (result.status !== 'saved') return { error: result.error };
    let held = item.snapshot;
    if (halfMade) {
      const now = await readChannelRows(ctx.channelId);
      const row = now.find((r) => r.Id === result.itemId);
      if (row) held = snapshotOf(row, now);
    }
    // Only the call that logged the activity logs its values, so a replayed request adds nothing.
    if (result.history.recorded) await recordPlanChanges(ctx, changedSinceDelete({ ...item, snapshot: held }, result.itemId));
    const error = await overwrite(ctx, result.itemId, held, item.snapshot);
    return error ? { error } : { itemId: result.itemId };
  } catch (error) {
    if (error instanceof CallerRefused) return { error: error.message };
    log.warn('Recreating a deleted activity failed:', error instanceof Error ? error.message : error);
    return { error: 'Rock could not be reached.' };
  } finally {
    await release();
  }
}

/** Recreates, at its old place, each activity an apply deleted after `revision` that is still gone. */
export async function restoreAppliedDeletes(input: Input): Promise<RestoreAppliedDeletesResult> {
  const found = await read(input, { writes: true });
  if (!found.ok) return { success: false, error: found.error };

  const newIds = new Map(Object.entries(found.back).map(([oldId, newId]) => [Number(oldId), newId]));
  const failed: Array<{ title: string; error: string }> = [];
  const came: string[] = [];
  for (const item of found.gone) {
    const title = htmlToPlainText(item.snapshot.title);
    const { afterItemId } = item.snapshot;
    const made = await remake(found.ctx, item, afterItemId === null ? null : (newIds.get(afterItemId) ?? afterItemId));
    if ('error' in made) failed.push({ title, error: made.error });
    else {
      came.push(title);
      newIds.set(item.itemId, made.itemId);
    }
  }
  return { success: true, restored: came.length, came, failed };
}
