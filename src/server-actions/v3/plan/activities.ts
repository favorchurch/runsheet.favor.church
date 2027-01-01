'use server';

import { randomUUID } from 'crypto';
import { CallerRefused, type CallerWrite } from '@/auth0-hooks/server/callerSession';
import type { SectionTiming } from '@/lib/v3/plan/sections';

import type {
  ActivityActionResult,
  ActivitySnapshot,
  DeleteActivityResult,
  MoveDirection,
  PlanActionFailure,
} from '@/lib/v3/plan/types';
import { sortRows } from '@/lib/v3/plan';
import {
  failure,
  gateEdit,
  opMarker,
  readChannelRows,
  runAddActivity,
  runDeleteActivity,
  runDuplicateActivity,
  runMoveActivity,
  runRestoreActivity,
  type PlanWriteContext,
  writeRefusal,
} from './operations';
import {
  AddActivityInputSchema,
  DeleteActivityInputSchema,
  ItemActionInputSchema,
  MoveActivityInputSchema,
  RestoreActivityInputSchema,
} from './schemas';
import { runSectionChange } from './sectionOps';

async function guarded<T extends { channelId: number }, R>(
  schema: { safeParse(input: unknown): { success: true; data: T } | { success: false } },
  input: unknown,
  write: CallerWrite,
  run: (ctx: PlanWriteContext, data: T) => Promise<R>,
): Promise<R | PlanActionFailure> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return failure('invalid', 'Invalid activity change.');

  const gate = await gateEdit(parsed.data.channelId);
  if (!gate.ok) return gate.failure;
  const refused = writeRefusal(write);
  if (refused) return refused;

  try {
    return await run(gate.ctx, parsed.data);
  } catch (error) {
    if (error instanceof CallerRefused) return failure('unauthorized', error.message);
    console.error('[v3-plan] activity change failed:', error instanceof Error ? error.message : error);
    return failure('rock-error', 'Failed to save changes to Rock.');
  }
}

/**
 * A heading is added the way any section change is: its end is checked, one version records it, and a
 * failure part way leaves nothing behind.
 */
async function addSection(
  ctx: PlanWriteContext,
  { afterItemId, title, section }: { afterItemId?: number | null; title: string; section: SectionTiming },
): Promise<ActivityActionResult> {
  const ids = sortRows((await readChannelRows(ctx.channelId)).map((row) => ({ id: row.Id, order: row.Order ?? 0 }))).map((row) => row.id);
  // As for an activity: null is the top, and an anchor that is gone or omitted is the end.
  const anchor = typeof afterItemId === 'number' ? ids.indexOf(afterItemId) : -1;
  const beforeItemId = afterItemId === null ? (ids[0] ?? null) : anchor >= 0 ? (ids[anchor + 1] ?? null) : null;
  const result = await runSectionChange(ctx, { channelId: ctx.channelId, requestKey: randomUUID(), fields: [], insert: { beforeItemId, title, section } });
  if (result.status === 'saved') return { status: 'saved', itemId: result.insertedItemId!, history: result.history };
  return result.status === 'failed' ? result : failure('conflict', 'The runsheet changed. Reload and try again.');
}

/** Adds an activity, or with `section` a heading, after `afterItemId` (null: at the top; omitted: at the end). */
export async function addActivity(input: {
  channelId: number;
  afterItemId?: number | null;
  title: string;
  durationMinutes?: number;
  section?: SectionTiming;
}): Promise<ActivityActionResult> {
  return guarded(AddActivityInputSchema, input, { method: 'POST', path: '/ContentChannelItems' }, (ctx, { section, ...data }) =>
    section ? addSection(ctx, { ...data, section }) : runAddActivity(ctx, data),
  );
}

/**
 * Swaps an activity with the one above or below it. With `passing` (Undo and Redo), only while Rock still
 * has those activities there, nearest first. With `whole` too, it goes past all of them in one write (issue 467).
 */
export async function moveActivity(input: {
  channelId: number;
  itemId: number;
  direction: MoveDirection;
  passing?: number[];
  whole?: boolean;
}): Promise<ActivityActionResult> {
  return guarded(MoveActivityInputSchema, input, { method: 'PATCH', path: '/ContentChannelItems' }, runMoveActivity);
}

/** Copies an activity, with its people, notes and song, directly below it. */
export async function duplicateActivity(input: { channelId: number; itemId: number }): Promise<ActivityActionResult> {
  return guarded(ItemActionInputSchema, input, { method: 'POST', path: '/ContentChannelItems' }, runDuplicateActivity);
}

/**
 * Deletes an activity and returns the snapshot restoreActivity needs for Undo. With `baseFields`, the activity as
 * the person had it, one that was changed since stays and the answer is a conflict.
 */
export async function deleteActivity(input: { channelId: number; itemId: number; baseFields?: Record<string, string> }): Promise<DeleteActivityResult> {
  return guarded(DeleteActivityInputSchema, input, { method: 'DELETE', path: '/ContentChannelItems' }, (ctx, data) => runDeleteActivity(ctx, data));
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
  return guarded(RestoreActivityInputSchema, input, { method: 'POST', path: '/ContentChannelItems' }, (ctx, data) =>
    runRestoreActivity(ctx, data.snapshot, data.requestKey === undefined ? undefined : opMarker(data.requestKey)),
  );
}
