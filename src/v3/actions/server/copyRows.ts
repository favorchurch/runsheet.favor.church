'use server';

import { createHash } from 'crypto';
import { z } from 'zod';
import { acquireFieldLock } from '@/lib/v3/fieldLock';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import { SONG_FIELD_KEY } from '@/lib/v3/plan/types';
import { requireV3ChannelEditAccess } from '@/server-actions/v3/internal/channelAccess';
import { loadSharedPlanDetails } from '@/server-actions/v3/internal/sharedPlanSource';
import { appendCopiedActivity, runSaveField } from '@/server-actions/v3/plan/operations';
import { ChannelIdSchema, ItemIdSchema } from '@/server-actions/v3/plan/schemas';
import { COPY_ROWS_LIMIT, planCopyRows, selectedCopyUpdates, type CopyRowsApplyInput, type CopyRowsApplyResult, type CopyRowsInput, type CopyRowsPreviewResult } from '../copyRows';
import { copyTargets } from '../services';

const Selection = z.object({
  sourceId: ChannelIdSchema,
  targetId: ChannelIdSchema,
  itemIds: z.array(ItemIdSchema).min(1).max(COPY_ROWS_LIMIT),
  includePeople: z.boolean(),
});
const Application = Selection.extend({
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
  replaceFields: z.array(z.string().min(1).max(140)).max(2000),
});
const badSelection = 'Select valid rows and a different destination service.';
const outdated = 'This plan changed since preview. Review it again before copying.';
const failed = 'Could not finish this copy. Reload the destination and check what saved before retrying.';

function eligible(input: CopyRowsInput): boolean {
  return input.sourceId !== input.targetId && new Set(input.itemIds).size === input.itemIds.length;
}

async function accessPair(input: CopyRowsInput) {
  const [source, target] = await Promise.all([
    requireV3ChannelEditAccess(input.sourceId),
    requireV3ChannelEditAccess(input.targetId),
  ]);
  if (!source.allowed || !target.allowed) return null;
  const ctx = { channelId: input.targetId, actor: target.actor };
  // Re-evaluate on the server, not just against the menu options saved in the browser.
  if (copyTargets({ channelId: input.sourceId, name: source.channelName }, [{ channelId: input.targetId, name: target.channelName, time: '' }]).length !== 1) return null;
  return { ctx, sourceName: source.channelName, targetName: target.channelName };
}

async function freshPreview(input: CopyRowsInput, access: NonNullable<Awaited<ReturnType<typeof accessPair>>>) {
  // Bypass the shared cache and omit any caller-specific roster data and restricted notes.
  const [source, target] = await Promise.all([loadSharedPlanDetails(input.sourceId, true), loadSharedPlanDetails(input.targetId, true)]);
  if (source.details.name !== access.sourceName || target.details.name !== access.targetName) return null;
  const sourcePlan = buildServicePlan({ details: source.details, canEdit: true, roster: null });
  const targetPlan = buildServicePlan({ details: target.details, canEdit: true, roster: null });
  const rows = planCopyRows(sourcePlan, targetPlan, input.itemIds, input.includePeople, target.details.columns.some((c) => c.key === SONG_FIELD_KEY), { source: source.rowLineage, target: target.rowLineage });
  if (rows.length !== input.itemIds.length) return null;
  const fingerprint = createHash('sha256').update(JSON.stringify([
    input.sourceId,
    input.targetId,
    input.includePeople,
    access.sourceName,
    access.targetName,
    rows,
  ])).digest('hex');
  return { rows, fingerprint };
}

export async function previewCopyRows(input: CopyRowsInput): Promise<CopyRowsPreviewResult> {
  const parsed = Selection.safeParse(input);
  if (!parsed.success || !eligible(parsed.data)) return { success: false, error: badSelection };
  try {
    const access = await accessPair(parsed.data);
    if (!access) return { success: false, error: 'You cannot copy to this service.' };
    const preview = await freshPreview(parsed.data, access);
    return preview ? {
      success: true,
      preview: { fingerprint: preview.fingerprint, rows: preview.rows.map(({ identity: _identity, ...row }) => row) },
    } : { success: false, error: 'The selected rows or services changed. Reload and try again.' };
  } catch {
    return { success: false, error: 'Could not read this service. Nothing was copied.' };
  }
}

export async function applyCopyRows(input: CopyRowsApplyInput): Promise<CopyRowsApplyResult> {
  const result: CopyRowsApplyResult = { added: 0, updated: 0, failures: [] };
  const parsed = Application.safeParse(input);
  const stop = (error: string) => ({ ...result, error });
  if (!parsed.success || !eligible(parsed.data)) return stop(badSelection);
  const selection = parsed.data;
  try {
    const access = await accessPair(selection);
    if (!access) return stop('You cannot copy to this service.');
    const lock = await acquireFieldLock(selection.targetId, 0, 'copy-rows');
    if (!lock) return stop('Another copy is running for this service. Preview again in a moment.');
    const checkLease = async () => { if (!(await lock.renew())) throw new Error('Copy lease expired.'); };
    try {
      const preview = await freshPreview(selection, access);
      if (!preview || preview.fingerprint !== selection.fingerprint) return stop(outdated);
      const allowed = new Set(preview.rows.flatMap((row) => row.updates.filter((cell) => cell.conflict).map((cell) => cell.id)));
      if (selection.replaceFields.some((key) => !allowed.has(key))) return stop(outdated);
      const replacements = new Set(selection.replaceFields);

      // Rock throttles bursts. Each destination and row runs in order; every edit has an independent
      // field-level concurrency check as well as the reviewed snapshot check above.
      for (const row of preview.rows) {
        await checkLease();
        if (row.kind === 'add') {
          const add = await appendCopiedActivity(access.ctx, row.addFields, row.identity, checkLease);
          if (add.status === 'saved') result.added += 1;
          else {
            result.failures.push(`${row.title}: ${add.error}`);
            if (add.reason === 'unauthorized' || add.reason === 'rock-error') return stop(failed);
          }
          continue;
        }
        let updated = false;
        for (const { field, base } of selectedCopyUpdates(row, replacements)) {
          await checkLease();
          const saved = await runSaveField(access.ctx, { itemId: row.targetId!, field: field.key, baseValue: base.raw, value: field.raw }, row.identity);
          if (saved.status === 'saved') {
            if (!updated) result.updated += 1;
            updated = true;
          }
          else {
            result.failures.push(`${row.title} · ${field.label}: ${saved.status === 'conflict' ? 'Changed during copy; left untouched.' : saved.error}`);
            if (saved.status === 'failed' && (saved.reason === 'unauthorized' || saved.reason === 'rock-error')) return stop(failed);
          }
        }
      }
      return result;
    } finally {
      await lock();
    }
  } catch {
    return stop(failed);
  }
}
