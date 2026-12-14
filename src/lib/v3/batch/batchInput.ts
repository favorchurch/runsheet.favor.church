/**
 * Server-side checks of a batch create request that need no Rock data. The
 * Rock-dependent checks (which options apply, the Upcoming count range, the
 * rows to retry) run in createBatch against a fresh plan.
 */
import { isBatchMode, type BatchMode, type BatchRow } from './batchPlan';

export const BATCH_ERRORS = {
  choose: 'Choose a campus, a type, a date and a Rock schedule.',
  createFor: 'Choose what to create.',
  notOffered: 'That choice is not available for this schedule and date any more. Choose another.',
  newSchedule: 'A new schedule creates the runsheet for its first date only.',
  rows: 'Some of those runsheets are not part of this batch any more. Start again.',
  rockUnavailable: 'Could not check Rock for this batch. Nothing was created. Try again.',
  notReached: 'Not created yet: the batch ran out of time. Try again to create it.',
} as const;

/**
 * A batch runs in one request. Rows not started within this budget come back
 * failed (code unavailable) so Try again creates them, instead of the request
 * timing out with some runsheets made and no row results.
 */
export const BATCH_TIME_BUDGET_MS = 40_000;

export interface BatchRequestShape {
  mode?: unknown;
  newSchedule?: unknown;
  only?: unknown;
}

/** The mode, or the field error for "Create for". */
export function checkBatchMode(input: BatchRequestShape): { ok: true; mode: BatchMode } | { ok: false; error: string } {
  if (input.newSchedule != null) return { ok: false, error: BATCH_ERRORS.newSchedule };
  return isBatchMode(input.mode) ? { ok: true, mode: input.mode } : { ok: false, error: BATCH_ERRORS.createFor };
}

/**
 * The rows to create: all of them, or only the keys asked for (Try again),
 * kept in list order. Null when a key is not in the batch or none is given.
 */
export function selectRows(rows: BatchRow[], only: unknown): BatchRow[] | null {
  if (only == null) return rows;
  if (!Array.isArray(only) || only.length === 0 || !only.every((k) => typeof k === 'string')) return null;
  const keys = new Set(only as string[]);
  const picked = rows.filter((r) => keys.has(r.key));
  return picked.length === keys.size ? picked : null;
}
