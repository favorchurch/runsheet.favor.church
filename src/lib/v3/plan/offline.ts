import { canonicalFieldKey } from './fields';
import type { OfflineOp } from './types';

/** One unit of offline work: an op, plus the ids of every queued op it stands for. */
export interface OfflineStep {
  op: OfflineOp;
  opIds: string[];
}

/**
 * Folds a chain of edits to the same field (each made on top of the previous one, so its base is
 * the previous value) into a single save from the first base to the last value. Without this a
 * replayed batch would report the earlier links as conflicts against the user's own later value.
 * A structural op ends every chain, since it can change which row an id or position refers to.
 */
export function coalesceFieldEdits(ops: readonly OfflineOp[]): OfflineStep[] {
  const steps: OfflineStep[] = [];
  const chains = new Map<string, OfflineStep>();

  for (const op of ops) {
    if (op.kind !== 'saveField') {
      chains.clear();
      steps.push({ op, opIds: [op.opId] });
      continue;
    }

    const key = `${typeof op.itemId}:${op.itemId}|${canonicalFieldKey(op.field)}`;
    const chain = chains.get(key);
    if (chain && chain.op.kind === 'saveField' && chain.op.value === op.baseValue) {
      chain.op = { ...chain.op, value: op.value };
      chain.opIds.push(op.opId);
      continue;
    }

    const step: OfflineStep = { op, opIds: [op.opId] };
    chains.set(key, step);
    steps.push(step);
  }

  return steps;
}
