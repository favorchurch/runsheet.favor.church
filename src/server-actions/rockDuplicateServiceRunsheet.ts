'use server';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { extractRunsheetCampuses } from '@/lib/runsheetCampus';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockGetRosterAssignments, type RockRosterAssignmentsResult } from '@/server-actions/rockGetRosterAssignments';
import type { BulkSaveResult, DynamicAttributeColumn, RunsheetItemRow, RunsheetDetails, RunsheetColumnMetadata } from '@/types/Runsheet';

const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;

export async function rockDuplicateServiceRunsheet(
  targetTitle: string,
  contentChannelTypeId: number = 13,
  categoryId?: number,
  itemsToDuplicate: RunsheetItemRow[] = [],
  columns?: DynamicAttributeColumn[],
  subtitle?: string,
  startTime?: string,
  columnMetadata?: RunsheetColumnMetadata,
): Promise<{
  success: boolean;
  /** Set with success false when the channel was created but not every activity copied. */
  id?: number;
  partial?: boolean;
  data?: RunsheetDetails;
  rosterData?: RockRosterAssignmentsResult;
  error?: string;
}> {
  try {
    const session = await getRockSession();

    // 1. Enforce edit and campus gating before any Rock mutation.
    const access = await assertRunsheetEditAccess(session, targetTitle);
    if (!access.allowed) {
      return { success: false, error: access.error };
    }

    if (extractRunsheetCampuses(targetTitle).length !== 1) {
      return { success: false, error: 'Runsheet titles must contain exactly one campus marker.' };
    }

    if (contentChannelTypeId !== RUNSHEET_CONTENT_CHANNEL_TYPE_ID) {
      return { success: false, error: 'Invalid runsheet content channel type.' };
    }

    // 2. Create the new ContentChannel in Rock RMS
    const result = await rockPost('/ContentChannels', {
      Name: targetTitle,
      ContentChannelTypeId: RUNSHEET_CONTENT_CHANNEL_TYPE_ID,
      RequiresApproval: false,
      IsIndexEnabled: true,
      EnablePersonalization: true,
      IsStructuredContent: true,
      ItemsManuallyOrdered: true,
    });

    const newChannelId: number = typeof result === 'number' ? result : (result?.Id || result?.id || Number(result));

    if (!newChannelId || isNaN(newChannelId)) {
      throw new Error('Failed to retrieve new ContentChannel ID from Rock RMS response');
    }

    // 3. Category note: Rock RMS does not support attaching categories to
    //    ContentChannels via REST API (runsheets are grouped by title convention).
    //    We retain the categoryId parameter for caller signature compatibility.

    // 4. Clone all items into the new runsheet channel, omitting stale Roster: rows
    // so the new target service receives its own roster from Rock Group Scheduler.
    const preparedItems: RunsheetItemRow[] = itemsToDuplicate
      .filter((row) => !(row.title && row.title.startsWith('Roster:')))
      .map((row, idx) => ({
        ...row,
        id: `dup_${idx}_${Date.now()}`,
        isNew: true,
        order: idx + 1,
      }));

    if (preparedItems.length > 0 || columnMetadata !== undefined || subtitle !== undefined || startTime !== undefined) {
      let saved: BulkSaveResult;
      try {
        saved = await rockBulkSaveRunsheetItems(newChannelId, preparedItems, [], columns, subtitle, startTime, columnMetadata);
      } catch (saveErr) {
        console.error('Error copying items into duplicated runsheet:', saveErr);
        saved = { success: false };
      }
      // The new channel exists whatever happened, so a failed copy is reported with its id and never as success.
      if (!saved.success) {
        const copied = saved.results?.filter((result) => result.ok).length;
        const progress = copied === undefined ? '' : ` ${copied} of ${preparedItems.length} activities copied.`;
        return {
          success: false,
          partial: true,
          id: newChannelId,
          error: `The new service was created, but its activities did not all copy.${progress} Check it in Services before using it, or delete it and try again.`,
        };
      }
    }

    let rosterData: RockRosterAssignmentsResult | undefined = undefined;
    try {
      rosterData = await rockGetRosterAssignments(targetTitle);
    } catch (rosterErr) {
      console.warn('Could not preload roster assignments for duplicated runsheet:', rosterErr);
    }

    const details = await rockGetRunsheetDetails(newChannelId);
    if (details.success && details.data) {
      return {
        success: true,
        id: newChannelId,
        data: details.data,
        rosterData,
      };
    }

    return {
      success: true,
      id: newChannelId,
      rosterData,
    };
  } catch (err: any) {
    console.error('Error duplicating runsheet:', err);
    return {
      success: false,
      error: 'Failed to duplicate runsheet.',
    };
  }
}
