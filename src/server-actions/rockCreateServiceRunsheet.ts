'use server';

import { createHash } from 'node:crypto';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet, rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { extractRunsheetCampus, extractRunsheetCampuses } from '@/lib/runsheetCampus';
import { isStandaloneOneOffRunsheet } from '@/lib/oneOffRunsheet';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { rockEnsureRunsheetTemplate } from '@/server-actions/rockEnsureRunsheetTemplate';
import { buildDefaultTemplateItems } from '@/lib/runsheetTemplate';
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockGetRosterAssignments, type RockRosterAssignmentsResult } from '@/server-actions/rockGetRosterAssignments';
import type { RunsheetDetails, RunsheetItemRow } from '@/types/Runsheet';

const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;

/**
 * Stable UUIDv8 for a standalone session. Rock's ContentChannel inherits
 * Entity.Guid's unique database index, so concurrent REST inserts for the
 * same canonical title cannot both commit. Keep the domain/version stable.
 */
function standaloneSessionGuid(title: string): string {
  const canonical = canonicalSessionTitle(title);
  const bytes = createHash('sha256').update('favor-runsheet:standalone-session:v1\0').update(canonical).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function canonicalSessionTitle(title: string): string {
  return title.normalize('NFC').split('//').map((part) => part.trim().replace(/\s+/g, ' ').toLowerCase()).join('//');
}

/** The campus template's rows as unsaved items, or [] if it can't be used. */
async function loadCampusTemplateItems(title: string): Promise<RunsheetItemRow[]> {
  const campus = extractRunsheetCampus(title);
  if (!campus) return [];

  const template = await rockEnsureRunsheetTemplate(campus);
  if (!template.success || !template.id) return [];

  const details = await rockGetRunsheetDetails(template.id);
  if (!details.success || !details.data) return [];

  const stamp = Date.now();
  return details.data.items
    .filter((row) => !(row.title && row.title.startsWith('Roster:')))
    .map((row, idx) => ({
      ...row,
      id: `new_${idx}_${stamp}`,
      isNew: true,
      changedKeys: undefined,
      order: idx + 1,
      // A fresh runsheet must not inherit the template's cross-service keys.
      attributeValues: { ...row.attributeValues, [SIBLINGKEY_ATTRIBUTE_KEY]: '' },
    }));
}

export interface RockCreateServiceRunsheetOptions {
  skipIfExists?: boolean;
}

export async function rockCreateServiceRunsheet(
  title: string,
  contentChannelTypeId: number,
  _categoryId?: number,
  options?: RockCreateServiceRunsheetOptions,
): Promise<{
  success: boolean;
  id?: number;
  data?: RunsheetDetails;
  rosterData?: RockRosterAssignmentsResult;
  error?: string;
  skipped?: boolean;
  /** A new one-off channel was saved, but its initial template write was not confirmed. */
  setupUnconfirmed?: true;
}> {
  try {
    const session = await getRockSession();

    const access = await assertRunsheetEditAccess(session, title);
    if (!access.allowed) {
      return { success: false, error: access.error };
    }

    if (extractRunsheetCampuses(title).length !== 1) {
      return { success: false, error: 'Runsheet titles must contain exactly one campus marker.' };
    }

    if (contentChannelTypeId !== RUNSHEET_CONTENT_CHANNEL_TYPE_ID) {
      return { success: false, error: 'Invalid runsheet content channel type.' };
    }

    const standalone = isStandaloneOneOffRunsheet(title);
    const guid = standalone ? standaloneSessionGuid(title) : undefined;
    const escapedTitle = title.replace(/'/g, "''");
    const titleFilter = `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID} and Name eq '${escapedTitle}'`;

    // Reuse older channels that predate deterministic UUIDs.
    if (standalone || options?.skipIfExists) {
      const existing = await rockGet('/ContentChannels', {
        $filter: titleFilter,
        $select: 'Id',
        $top: 1,
      }, true) as Array<{ Id: number }> | null;
      const existingId = existing?.[0]?.Id;
      if (existingId && Number.isSafeInteger(existingId)) {
        return { success: true, id: existingId, skipped: true };
      }
    }

    let result;
    try {
      result = await rockPost('/ContentChannels', {
        Name: title,
        ...(guid && { Guid: guid }),
        ContentChannelTypeId: RUNSHEET_CONTENT_CHANNEL_TYPE_ID,
        RequiresApproval: false,
        IsIndexEnabled: true,
        EnablePersonalization: true,
        IsStructuredContent: true,
        ItemsManuallyOrdered: true,
      });
    } catch (error) {
      // Rock may reject a concurrent insert as an ordinary server error, or
      // the HTTP reply may be lost after commit. Only recover an exact winner
      // with this UUID, type, authorized title, and a real positive ID.
      if (guid) {
        const rows = await rockGet('/ContentChannels', {
          $filter: titleFilter,
          $select: 'Id,Guid,Name,ContentChannelTypeId',
          $top: 25,
        }, true) as Array<{ Id: number; Guid: string; Name: string; ContentChannelTypeId: number }> | null;
        const winner = rows?.find((row) =>
          row.Guid?.toLowerCase() === guid && row.ContentChannelTypeId === RUNSHEET_CONTENT_CHANNEL_TYPE_ID &&
          Number.isSafeInteger(row.Id) && row.Id > 0 && typeof row.Name === 'string' &&
          canonicalSessionTitle(row.Name) === canonicalSessionTitle(title),
        );
        if (winner) return { success: true, id: winner.Id, skipped: true };
      }
      throw error;
    }

    // Rock RMS POST returns either the integer ID directly (e.g. 21) or an object { Id: 21 }
    const channelId: number = typeof result === 'number' ? result : (result?.Id || result?.id || Number(result));

    if (!channelId || isNaN(channelId)) {
      throw new Error('Failed to retrieve new ContentChannel ID from Rock RMS response');
    }

    // 2. Category note: Rock RMS does not support attaching categories to
    //    ContentChannels via REST API (runsheets are grouped by title convention).
    //    We retain the categoryId parameter for caller signature compatibility.

    // 3. Populate from the campus's master template, falling back to the
    //    hardcoded default so a new runsheet is never left empty.
    let preparedItems: RunsheetItemRow[] = [];
    try {
      preparedItems = await loadCampusTemplateItems(title);
    } catch (templateErr) {
      console.warn('Could not load campus master template, using default:', templateErr);
    }
    if (preparedItems.length === 0) preparedItems = buildDefaultTemplateItems();

    let setupUnconfirmed = false;
    try {
      const templateWrite = await rockBulkSaveRunsheetItems(channelId, preparedItems, []);
      setupUnconfirmed = standalone && templateWrite?.success !== true;
    } catch (templateErr) {
      console.warn('Could not populate initial template items:', templateErr);
      setupUnconfirmed = standalone;
    }

    // The channel already exists. Report its receipt without an automatic
    // retry of template writes, which could duplicate or overwrite rows.
    if (standalone) {
      return { success: true, id: channelId, ...(setupUnconfirmed && { setupUnconfirmed: true as const }) };
    }

    // 4. Fetch the full, genuine runsheet details (real columns, real item IDs,
    //    and resolved person names) and preload roster assignments from Rock Group Scheduler.
    let rosterData: RockRosterAssignmentsResult | undefined = undefined;
    try {
      rosterData = await rockGetRosterAssignments(title);
    } catch (rosterErr) {
      console.warn('Could not preload roster assignments for new runsheet:', rosterErr);
    }

    const details = await rockGetRunsheetDetails(channelId);
    if (details.success && details.data) {
      return {
        success: true,
        id: channelId,
        data: details.data,
        rosterData,
      };
    }

    return {
      success: true,
      id: channelId,
      rosterData,
    };
  } catch (err: any) {
    console.error('Error creating content channel:', err);
    return { success: false, error: 'Failed to create runsheet.' };
  }
}
