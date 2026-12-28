'use server';

import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import type { ApplySectionChangeInput, ApplySectionChangeResult } from '@/lib/v3/sections/change/types';
import { failure, gateEdit, writeRefusal } from './operations';
import { ApplySectionChangeInputSchema } from './schemas';
import { runSectionChange } from './sectionOps';

/**
 * Makes a section, changes its set time or turns it back into an activity, as one version (runsheet
 * 255). Edit access is checked here; every item must be on the runsheet; nothing is written when a
 * base value no longer matches Rock. The answer carries the change that takes it back.
 */
export async function applySectionChange(input: ApplySectionChangeInput): Promise<ApplySectionChangeResult> {
  const parsed = ApplySectionChangeInputSchema.safeParse(input);
  if (!parsed.success) return failure('invalid', 'Invalid section change.');

  const gate = await gateEdit(parsed.data.channelId);
  if (!gate.ok) return gate.failure;
  const refused = writeRefusal({ method: 'PATCH', path: '/ContentChannelItems' });
  if (refused) return refused;

  try {
    return await runSectionChange(gate.ctx, parsed.data);
  } catch (error) {
    if (error instanceof CallerRefused) return failure('unauthorized', error.message);
    console.error('[v3-plan] section change failed:', error instanceof Error ? error.message : error);
    return failure('rock-error', 'Failed to save changes to Rock.');
  }
}
