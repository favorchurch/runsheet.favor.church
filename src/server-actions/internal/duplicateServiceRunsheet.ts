import 'server-only';

import { CallerRefused } from '@/auth0-hooks/server/callerSession';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { postRunsheetChannel, withEventFill, type EventChannelIdentity, type EventChannelRow } from '@/server-actions/internal/eventChannelCreate';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { extractRunsheetCampuses } from '@/lib/runsheetCampus';
import { assertRunsheetEditAccess } from '@/server-actions/runsheetAuthorization';
import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { rockGetRosterAssignments, type RockRosterAssignmentsResult } from '@/server-actions/rockGetRosterAssignments';
import type { BulkSaveResult, DynamicAttributeColumn, RunsheetItemRow, RunsheetDetails, RunsheetColumnMetadata } from '@/types/Runsheet';

const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;

export async function duplicateServiceRunsheetInternal(
  targetTitle: string,
  contentChannelTypeId: number = 13,
  categoryId?: number,
  itemsToDuplicate: RunsheetItemRow[] = [],
  columns?: DynamicAttributeColumn[],
  subtitle?: string,
  startTime?: string,
  columnMetadata?: RunsheetColumnMetadata,
  identity?: EventChannelIdentity,
): Promise<{
  success: boolean;
  /** Set with success false when the channel was created but not every activity copied. */
  id?: number;
  partial?: boolean;
  skipped?: boolean;
  recovered?: boolean;
  eventChannel?: EventChannelRow;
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
    const refused = callerRefusal({ method: 'POST', path: '/ContentChannels' });
    if (refused) return { success: false, error: refused };

    if (extractRunsheetCampuses(targetTitle).length !== 1) {
      return { success: false, error: 'Runsheet titles must contain exactly one campus marker.' };
    }

    if (contentChannelTypeId !== RUNSHEET_CONTENT_CHANNEL_TYPE_ID) {
      return { success: false, error: 'Invalid runsheet content channel type.' };
    }

    const channel = await postRunsheetChannel(targetTitle, identity);
    if (channel.existing) return { success: true, id: channel.id, skipped: true, eventChannel: channel.row };
    const newChannelId = channel.id;
    const result = await withEventFill(identity, newChannelId, async () => {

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
        saved = await rockBulkSaveRunsheetItems(newChannelId, preparedItems, [], columns, identity ? undefined : subtitle, startTime, columnMetadata);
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
    });
    return channel.recovered && result.success ? { ...result, skipped: true, recovered: true } : result;
  } catch (err: any) {
    if (identity) throw err;
    if (err instanceof CallerRefused) return { success: false, error: err.message };
    console.error('Error duplicating runsheet:', err);
    return {
      success: false,
      error: 'Failed to duplicate runsheet.',
    };
  }
}
