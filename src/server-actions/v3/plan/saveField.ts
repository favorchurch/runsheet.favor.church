'use server';

import type { SaveFieldInput, SaveFieldResult } from '@/lib/v3/plan/types';
import { invalidatePlanCache } from '@/server-actions/v3/internal/planCache';
import { failure, gateEdit, runSaveField } from './operations';
import { SaveFieldInputSchema } from './schemas';

/**
 * Saves one activity field to Rock with field-level optimistic concurrency.
 *
 * `baseValue` is the value the client loaded. When Rock now holds something else, nothing is
 * written and the result is a conflict carrying their value and, when the change log knows it,
 * who made it. Otherwise the value is written and the Rock read-back is returned. Rich-text values
 * must arrive sanitised by `sanitizeRichText` (see `prepareSaveFieldInput`); anything else is rejected.
 * The successful write records a change set in the V3 store; a store failure does not fail the save,
 * and it drops the channel's shared plan cache so the next read loads the new value.
 */
export async function saveField(input: SaveFieldInput): Promise<SaveFieldResult> {
  const parsed = SaveFieldInputSchema.safeParse(input);
  if (!parsed.success) return failure('invalid', 'Invalid field save.');

  const gate = await gateEdit(parsed.data.channelId);
  if (!gate.ok) return gate.failure;

  try {
    const result = await runSaveField(gate.ctx, parsed.data);
    if (result.status === 'saved') invalidatePlanCache(parsed.data.channelId);
    return result;
  } catch (error) {
    console.error('[v3-plan] saveField failed:', error instanceof Error ? error.message : error);
    return failure('rock-error', 'Failed to save changes to Rock.');
  }
}
