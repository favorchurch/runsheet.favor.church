'use server';

import { fieldFit, readableValue } from '@/lib/v3/apply/fit';
import type { ApplyChange, ApplyFit, ReadApplyTargetInput, ReadApplyTargetResult } from '@/lib/v3/apply/types';
import { serverLog } from '@/lib/serverLog';
import { canonicalFieldKey } from '@/lib/v3/plan/fields';
import { deleteSeen, gateApplyPair, NOT_A_TARGET, readPair, refusal, type LiveTarget } from './liveService';
import { ReadApplyTargetSchema } from './schemas';

const log = serverLog('v3Apply');

function fitOf(change: ApplyChange, targetItemId: number | undefined, target: LiveTarget): ApplyFit {
  const { id } = change;
  const activity = targetItemId === undefined ? undefined : target.activities.get(targetItemId);
  if (!activity) return { id, fit: 'missing' };
  if (change.kind === 'delete') return { id, fit: 'ready', targetItemId: activity.id, seen: deleteSeen(activity, target.activities) };
  const cell = activity.cells.get(canonicalFieldKey(change.field));
  if (!cell) return { id, fit: 'missing' };
  const fit = fieldFit(cell.kind, cell.value, change.before, change.after);
  const found = { id, targetItemId: activity.id, seen: cell.seen };
  return fit === 'replace' ? { ...found, fit, current: readableValue(cell.kind, cell.value, target.startMinutes) } : { ...found, fit };
}

/** How each change listed in the sheet fits one target. Reads only. */
export async function readApplyTarget(input: ReadApplyTargetInput): Promise<ReadApplyTargetResult> {
  const parsed = ReadApplyTargetSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Invalid changes.' };
  const { sourceChannelId, targetChannelId, changes } = parsed.data;
  try {
    const pair = await gateApplyPair(sourceChannelId, targetChannelId);
    if (!pair) return { success: false, error: NOT_A_TARGET };
    const { sourceRows, target, matches } = await readPair(sourceChannelId, targetChannelId, changes);
    return {
      success: true,
      fits: changes.map((change) => {
        const reason = refusal(change, target, sourceRows);
        if (reason) return { id: change.id, fit: 'refused', reason };
        // A target that already took a rename, as after an apply whose answer was lost, matches by the new title.
        return fitOf(change, matches.before.get(change.itemId) ?? matches.renamed.get(change.itemId), target);
      }),
    };
  } catch (error) {
    log.warn('Could not read a service to apply to:', error instanceof Error ? error.message : error);
    return { success: false, error: 'Could not read this service. Try again.' };
  }
}
