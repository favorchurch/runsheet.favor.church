'use server';

import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { runSaveDraft } from './draftOps';
import { failure, gateEdit, writeRefusal } from './operations';
import { SaveDraftInputSchema } from './schemas';

/**
 * The one Save of a runsheet draft (runsheet 542). Edit access is checked here, as for saveField.
 * Nothing is written when anything in the draft was changed by someone else since: the answer names
 * each with both values. Otherwise the draft is written and recorded as one version, and the answer
 * says item by item what is stored. Sent again, with the same saveKey, it stores nothing twice.
 */
export async function saveDraft(input: SaveDraftInput): Promise<SaveDraftResult> {
  const parsed = SaveDraftInputSchema.safeParse(input);
  if (!parsed.success) return failure('invalid', 'Invalid save.');

  const gate = await gateEdit(parsed.data.channelId);
  if (!gate.ok) return gate.failure;
  const refused = writeRefusal({ method: 'PATCH', path: '/ContentChannelItems' });
  if (refused) return refused;

  try {
    return await runSaveDraft(gate.ctx, parsed.data);
  } catch (error) {
    if (error instanceof CallerRefused) return failure('unauthorized', error.message);
    console.error('[v3-plan] save failed:', error instanceof Error ? error.message : error);
    return failure('rock-error', 'Failed to save changes to Rock.');
  }
}
