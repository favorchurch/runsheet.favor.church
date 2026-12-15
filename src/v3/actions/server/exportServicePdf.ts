'use server';

import { z } from 'zod';
import { buildExportFilename, renderRunsheetPdf } from '@/lib/runsheetExport';
import { getServicePlan } from '@/server-actions/v3/plan/getServicePlan';
import { buildExportPayload } from '../exportPayload';
import { payloadToExportModel } from '../exportModel';
import type { ExportPdfInput, ExportPdfResult } from '../types';

const InputSchema = z.object({
  channelId: z.number().int().positive().max(2_147_483_647),
  view: z.enum(['all', 'platform', 'band', 'screens', 'broadcast', 'lighting', 'audio']),
  includeKeyRoles: z.boolean(),
});

const EXPORT_FAILED = 'Could not make the PDF right now.';

/**
 * Renders the PDF of a service cut for one team view. The plan is read on the server through
 * getServicePlan, which enforces campus, Kids and Grow view access, and the PDF is built from
 * buildExportPayload: nothing the client sends beyond the view and the key roles choice reaches the
 * page, and preacher notes are not part of the payload.
 */
export async function exportServicePdf(input: ExportPdfInput): Promise<ExportPdfResult> {
  const parsed = InputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Invalid export request.' };

  const loaded = await getServicePlan(parsed.data.channelId);
  if (!loaded.success) return { success: false, error: loaded.error };

  try {
    const payload = buildExportPayload(loaded.plan, { view: parsed.data.view, includeKeyRoles: parsed.data.includeKeyRoles });
    const pdf = await renderRunsheetPdf(payloadToExportModel(payload));
    const filename = buildExportFilename(loaded.plan.name, parsed.data.channelId);
    return { success: true, filename, base64: pdf.toString('base64') };
  } catch (error) {
    console.error('[v3-actions] export failed:', error instanceof Error ? error.message : error);
    return { success: false, error: EXPORT_FAILED };
  }
}
