'use server';

import { coalesceFieldEdits } from '@/lib/v3/plan/offline';
import type { ApplyOfflineBatchResult, OfflineItemRef, OfflineOp, OfflineOpResult } from '@/lib/v3/plan/types';
import { invalidatePlanCache } from '@/server-actions/v3/internal/planCache';
import {
  failure,
  gateEdit,
  opMarker,
  runAddActivity,
  runDeleteActivity,
  runDuplicateActivity,
  runMoveActivity,
  runSaveField,
  type PlanWriteContext,
} from './operations';
import { ApplyOfflineBatchInputSchema } from './schemas';

const UNRESOLVED_REF = failure('not-found', 'This activity was not created, so the change could not be applied.');

async function applyOp(ctx: PlanWriteContext, op: OfflineOp, created: Map<string, number>): Promise<OfflineOpResult['result']> {
  const resolve = (ref: OfflineItemRef): number | null => (typeof ref === 'number' ? ref : created.get(ref) ?? null);

  switch (op.kind) {
    case 'saveField': {
      const itemId = resolve(op.itemId);
      if (itemId === null) return UNRESOLVED_REF;
      return runSaveField(ctx, { itemId, field: op.field, baseValue: op.baseValue, value: op.value });
    }
    case 'add': {
      const afterItemId = op.afterItemId === null ? null : resolve(op.afterItemId);
      // An anchor that was never created appends at the end rather than dropping the activity.
      const result = await runAddActivity(
        ctx,
        {
          afterItemId: afterItemId ?? (op.afterItemId === null ? null : undefined),
          title: op.title,
          durationMinutes: op.durationMinutes,
        },
        opMarker(op.opId),
      );
      if (result.status === 'saved' && op.clientId) created.set(op.clientId, result.itemId);
      return result;
    }
    case 'duplicate': {
      const itemId = resolve(op.itemId);
      if (itemId === null) return UNRESOLVED_REF;
      const result = await runDuplicateActivity(ctx, { itemId }, opMarker(op.opId));
      if (result.status === 'saved' && op.clientId) created.set(op.clientId, result.itemId);
      return result;
    }
    case 'move': {
      const itemId = resolve(op.itemId);
      if (itemId === null) return UNRESOLVED_REF;
      let baseAfterItemId: number | null | undefined = undefined;
      if (op.baseAfterItemId !== undefined) {
        baseAfterItemId = op.baseAfterItemId === null ? null : resolve(op.baseAfterItemId);
        if (baseAfterItemId === null && op.baseAfterItemId !== null) return UNRESOLVED_REF;
      }
      return runMoveActivity(ctx, { itemId, direction: op.direction, baseAfterItemId });
    }
    case 'delete': {
      const itemId = resolve(op.itemId);
      if (itemId === null) return UNRESOLVED_REF;
      return runDeleteActivity(ctx, { itemId });
    }
  }
}

/**
 * Replays edits made offline, in order, each with the base value it was made against, so a field
 * someone else changed meanwhile comes back as a conflict instead of being overwritten. Rows added
 * earlier in the batch can be referred to by their `clientId`. One failed op does not stop the rest.
 * Replaying a batch whose response was lost is safe: field saves resolve as unchanged, rows created
 * by add or duplicate are found by their op marker, and moves carrying `baseAfterItemId` are skipped
 * as conflicts once the order no longer matches. Successive edits to one field are folded into one
 * save (first base, last value), so replaying them does not conflict with the user's own last edit.
 * Once any op saved, the channel's shared plan cache is dropped.
 */
export async function applyOfflineBatch(input: { channelId: number; ops: OfflineOp[] }): Promise<ApplyOfflineBatchResult> {
  const parsed = ApplyOfflineBatchInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Invalid offline changes.', results: [] };

  const gate = await gateEdit(parsed.data.channelId);
  if (!gate.ok) {
    return {
      success: false,
      error: gate.failure.error,
      results: parsed.data.ops.map((op) => ({ opId: op.opId, result: gate.failure })),
    };
  }

  const created = new Map<string, number>();
  const resultById = new Map<string, OfflineOpResult['result']>();
  for (const step of coalesceFieldEdits(parsed.data.ops)) {
    let result: OfflineOpResult['result'];
    try {
      result = await applyOp(gate.ctx, step.op, created);
    } catch (error) {
      console.error('[v3-plan] offline op failed:', error instanceof Error ? error.message : error);
      result = failure('rock-error', 'Failed to save changes to Rock.');
    }
    for (const opId of step.opIds) resultById.set(opId, result);
  }

  // One result per queued op, in the order sent; folded edits share their chain's result.
  const results = parsed.data.ops.map((op) => ({ opId: op.opId, result: resultById.get(op.opId)! }));
  if (results.some((r) => r.result.status === 'saved')) invalidatePlanCache(parsed.data.channelId);
  return { success: results.every((r) => r.result.status === 'saved'), results };
}
