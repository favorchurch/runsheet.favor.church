'use server';

import type {
  ActivityActionResult,
  ActivitySnapshot,
  DeleteActivityResult,
  MoveDirection,
  PlanActionFailure,
} from '@/lib/v3/plan/types';
import {
  failure,
  gateEdit,
  opMarker,
  runAddActivity,
  runDeleteActivity,
  runDuplicateActivity,
  runMoveActivity,
  runRestoreActivity,
  type PlanWriteContext,
} from './operations';
import {
  AddActivityInputSchema,
  ItemActionInputSchema,
  MoveActivityInputSchema,
  RestoreActivityInputSchema,
} from './schemas';

async function guarded<T extends { channelId: number }, R>(
  schema: { safeParse(input: unknown): { success: true; data: T } | { success: false } },
  input: unknown,
  run: (ctx: PlanWriteContext, data: T) => Promise<R>,
): Promise<R | PlanActionFailure> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return failure('invalid', 'Invalid activity change.');

  const gate = await gateEdit(parsed.data.channelId);
  if (!gate.ok) return gate.failure;

  try {
    return await run(gate.ctx, parsed.data);
  } catch (error) {
    console.error('[v3-plan] activity change failed:', error instanceof Error ? error.message : error);
    return failure('rock-error', 'Failed to save changes to Rock.');
  }
}

/** Adds an activity after `afterItemId` (null: at the top; omitted: at the end). */
export async function addActivity(input: {
  channelId: number;
  afterItemId?: number | null;
  title: string;
  durationMinutes?: number;
}): Promise<ActivityActionResult> {
  return guarded(AddActivityInputSchema, input, runAddActivity);
}

/**
 * Swaps an activity with the one above or below it. With `passing` (Undo and Redo), only while Rock still
 * has those activities there, nearest first.
 */
export async function moveActivity(input: {
  channelId: number;
  itemId: number;
  direction: MoveDirection;
  passing?: number[];
}): Promise<ActivityActionResult> {
  return guarded(MoveActivityInputSchema, input, runMoveActivity);
}

/** Copies an activity, with its people, notes and song, directly below it. */
export async function duplicateActivity(input: { channelId: number; itemId: number }): Promise<ActivityActionResult> {
  return guarded(ItemActionInputSchema, input, runDuplicateActivity);
}

/** Deletes an activity and returns the snapshot restoreActivity needs for Undo. */
export async function deleteActivity(input: { channelId: number; itemId: number }): Promise<DeleteActivityResult> {
  return guarded(ItemActionInputSchema, input, runDeleteActivity);
}

/**
 * Undo for deleteActivity: recreates the activity where it was (it gets a new id). A caller that
 * sends the same `requestKey` again, because it never heard how the first call ended, gets the
 * activity that call made instead of a second one.
 */
export async function restoreActivity(input: {
  channelId: number;
  snapshot: ActivitySnapshot;
  requestKey?: string;
}): Promise<ActivityActionResult> {
  return guarded(RestoreActivityInputSchema, input, (ctx, data) =>
    runRestoreActivity(ctx, data.snapshot, data.requestKey === undefined ? undefined : opMarker(data.requestKey)),
  );
}
