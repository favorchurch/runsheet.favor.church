'use server';

import { z } from 'zod';
import { htmlToPlainText } from '@/lib/richText';
import { serverLog } from '@/lib/serverLog';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { getV3StoreConfig } from '@/server-actions/v3/internal/postgrestClient';
import { gateEdit, recordPlanChanges, runRestoreActivity, type PlanWriteContext } from '@/server-actions/v3/plan/operations';
import { ChannelIdSchema } from '@/server-actions/v3/plan/schemas';
import type { PreviewAppliedDeletesResult, RestoreAppliedDeletesResult } from '@/v3/history/types';
import { changedSinceDelete, findAppliedDeletes, type AppliedDelete } from './appliedDeletes';

const log = serverLog('v3AppliedDeletes');

const InputSchema = z.object({ channelId: ChannelIdSchema, revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) });

type Input = z.input<typeof InputSchema>;

/** The edit gate comes first: a viewer never gets as far as the snapshots. */
async function read(input: Input) {
  const parsed = InputSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: 'Invalid restore request.' };
  const gate = await gateEdit(parsed.data.channelId);
  if (!gate.ok) return { ok: false as const, error: gate.failure.error };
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
 * Recreates one activity while holding its lock, so two people restoring at once make one: the second
 * finds the first one's marker. The new id, or why it did not come back.
 */
async function remake(ctx: PlanWriteContext, item: AppliedDelete, afterItemId: number | null): Promise<{ itemId: number } | { error: string }> {
  const release = await acquireFieldLock(ctx.channelId, item.itemId, 'apply-restore');
  if (!release) return { error: 'Someone else is restoring it.' };
  try {
    const result = await runRestoreActivity(ctx, { ...item.snapshot, afterItemId }, item.marker);
    if (result.status !== 'saved') return { error: result.error };
    // Only the call that logged the activity logs its values, so a replayed request adds nothing.
    if (result.history.recorded) await recordPlanChanges(ctx, changedSinceDelete(item, result.itemId));
    return { itemId: result.itemId };
  } catch (error) {
    log.warn('Recreating a deleted activity failed:', error instanceof Error ? error.message : error);
    return { error: 'Rock could not be reached.' };
  } finally {
    await release();
  }
}

/** Recreates, at its old place, each activity an apply deleted after `revision` that is still gone. */
export async function restoreAppliedDeletes(input: Input): Promise<RestoreAppliedDeletesResult> {
  const found = await read(input);
  if (!found.ok) return { success: false, error: found.error };

  const newIds = new Map(Object.entries(found.back).map(([oldId, newId]) => [Number(oldId), newId]));
  const failed: Array<{ title: string; error: string }> = [];
  let restored = 0;
  for (const item of found.gone) {
    const { afterItemId } = item.snapshot;
    const made = await remake(found.ctx, item, afterItemId === null ? null : (newIds.get(afterItemId) ?? afterItemId));
    if ('error' in made) failed.push({ title: htmlToPlainText(item.snapshot.title), error: made.error });
    else {
      restored += 1;
      newIds.set(item.itemId, made.itemId);
    }
  }
  return { success: true, restored, failed };
}
