import type { ActivitySnapshot, PlanActivity, PlanColumn } from '@/lib/v3/plan/types';
import { createTableHistory, type SkippedStep, type TableHistory } from '@/v3/bulk/history';
import type { FieldSyncSnapshot } from '@/v3/sync/fieldSync';
import { applyLocalEdits, detailColumnKey, isLocalValueCurrent, storedValue } from '@/v3/sync/overlay';

/** How long a restore that got no answer is left alone before it is sent again: it may still be writing. */
export const RESTORE_HOLD_MS = 10_000;

/** An activity as it was taken out. */
export interface RemovedActivity {
  /** What it showed, with `fields` holding what Rock held. */
  activity: PlanActivity;
  /** Values Rock had not confirmed, to be saved on the activity that comes back. */
  unsaved: Array<{ field: string; value: string; base: string }>;
}

/** Everything the undo history of one service keeps (issue 307). Another service starts a new one. */
export interface Visit {
  channelId: number;
  history: TableHistory;
  /** Activity titles seen, by id. */
  titles: Map<number, string>;
  removed: WeakMap<ActivitySnapshot, RemovedActivity>;
  /**
   * Restores Rock has not answered for: the key to send again, when it may be sent, and what the runsheet
   * held when it was first sent, to know the activity it may have made. `unanswered` once a call got no
   * answer at all: an answered failure also holds the key, but is not taken to have left an activity.
   */
  restores: Map<ActivitySnapshot, { key: string; heldUntil: number; unanswered?: boolean; before: ReadonlySet<number>; from: PlanActivity }>;
  /** Writes Rock may hold, by what they change: they got no answer, or an error from Rock. */
  unanswered: Set<string>;
  /** How the activities this visit put in read: as they were put in, and as a reload first showed them. */
  added: Map<number, { versions: PlanActivity[]; reloaded: boolean }>;
}

export function createVisit(channelId: number): Visit {
  return { channelId, history: createTableHistory(), titles: new Map(), removed: new WeakMap(), restores: new Map(), unanswered: new Set(), added: new Map() };
}

export function keptValues(
  activity: PlanActivity,
  snapshot: FieldSyncSnapshot | undefined,
  plan: { serviceStartMinutes: number; columns: readonly Pick<PlanColumn, 'key'>[] },
): RemovedActivity {
  const unsaved: RemovedActivity['unsaved'] = [];
  if (!snapshot) return { activity, unsaved };
  const detailKey = detailColumnKey(plan.columns);
  const fields = { ...activity.fields };
  for (const entry of snapshot.entries.values()) {
    if (entry.itemId !== activity.id || !isLocalValueCurrent(entry, activity, detailKey)) continue;
    // A value failing a client check is not sent: the last one that passed is what there is to keep.
    const value = entry.state === 'invalid' ? (entry.lastValid ?? entry.loaded) : entry.value;
    if (entry.state === 'saved') {
      fields[entry.field] = value;
      continue;
    }
    const base = entry.base ?? entry.loaded;
    fields[entry.field] = base;
    if (value !== base) unsaved.push({ field: entry.field, value, base });
  }
  const [shown] = applyLocalEdits([activity], snapshot, plan);
  return { activity: { ...shown, fields }, unsaved };
}

/**
 * An activity as Rock is known to hold it. A value not saved is measured from what was on screen before it, until
 * the plan is read again with something else there: from then on the plan's value counts, or a refused save would
 * keep naming the old one.
 */
export function heldValues(activity: PlanActivity, snapshot: FieldSyncSnapshot | undefined, plan: Parameters<typeof keptValues>[2]): PlanActivity {
  const { activity: kept } = keptValues(activity, snapshot, plan);
  const detailKey = detailColumnKey(plan.columns);
  const fields = { ...kept.fields };
  for (const entry of snapshot?.entries.values() ?? []) {
    if (entry.itemId !== activity.id || entry.state === 'saved') continue;
    const now = storedValue(activity, entry.field, detailKey);
    if (now !== entry.loaded || now === entry.theirs) fields[entry.field] = now;
  }
  return { ...kept, fields };
}

/** What the toast says about a step that no longer matches: what was skipped and why. */
export function skippedMessage(step: SkippedStep, title: string | undefined): string {
  const what = title ? `"${title}"` : 'a change';
  const field = step.about?.field ? ` (${step.about.field})` : '';
  return `Skipped ${what}${field}: ${step.reason === 'gone' ? 'the activity is gone.' : 'it was changed since.'}`;
}
