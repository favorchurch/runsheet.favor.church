'use server';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { canEditGlobalRunsheet, canEditRunsheetChannel } from '@/lib/runsheetChannelAccess';
import type { GlobalTemplateGroup, GlobalTemplateOption } from '@/lib/v3/global/types';
import { readTemplateRecords } from '@/lib/v3/templates/defaults';
import { rockTemplateClient } from '@/server-actions/v3/templates/rockTemplateClient';

export type ListGlobalTemplatesResult =
  | { ok: true; groups: GlobalTemplateGroup[] }
  | { ok: false; code: 'unauthorized' | 'forbidden' | 'rock-error'; error: string };

/**
 * Lists runsheet templates the signed-in editor can already use, grouped by
 * campus, for seeding a new Global runsheet. Refuses users who cannot edit any campus.
 */
export async function listGlobalTemplates(): Promise<ListGlobalTemplatesResult> {
  let session: Awaited<ReturnType<typeof getRockSession>>;
  try {
    session = await getRockSession();
  } catch {
    return { ok: false, code: 'unauthorized', error: 'Unauthorized: Authentication required.' };
  }

  if (!canEditGlobalRunsheet(session)) {
    return { ok: false, code: 'forbidden', error: 'You do not have permission to create a Global runsheet.' };
  }

  try {
    const records = await readTemplateRecords(rockTemplateClient);
    const byCampus = new Map<RunsheetCampusCode, GlobalTemplateOption[]>();

    for (const record of records) {
      if (!canEditRunsheetChannel(session, record.channelName, [])) continue;
      const list = byCampus.get(record.campus) ?? [];
      list.push({
        id: record.id,
        name: record.name,
        type: record.type,
        isDefault: record.isDefault,
      });
      byCampus.set(record.campus, list);
    }

    const groups: GlobalTemplateGroup[] = [];
    for (const campus of RUNSHEET_CAMPUS_CODES) {
      const templates = byCampus.get(campus);
      if (!templates || templates.length === 0) continue;
      templates.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
      groups.push({ campus, templates });
    }

    return { ok: true, groups };
  } catch (error) {
    console.error('[v3/global] listGlobalTemplates failed', error instanceof Error ? error.message : error);
    return { ok: false, code: 'rock-error', error: 'Could not load templates from Rock. Try again.' };
  }
}
