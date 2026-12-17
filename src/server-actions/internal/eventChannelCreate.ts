import 'server-only';

import { rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';

export const EVENT_PENDING_FOREIGN_ID = 1;

export interface EventChannelIdentity {
  guid: string;
  eventId: string;
  venue?: string;
}

export interface EventChannelRow {
  Id: number;
  Name: string;
  ForeignGuid?: string | null;
  ForeignId?: number | null;
}

export async function readEventChannel(guid: string): Promise<EventChannelRow | null> {
  const rows = await rockGet('/ContentChannels', {
    $filter: `Guid eq guid'${guid}'`,
    $select: 'Id,Name,ForeignGuid,ForeignId',
    $top: 1,
  }, true) as EventChannelRow[] | null;
  return rows?.[0] ?? null;
}

export async function postRunsheetChannel(title: string, identity?: EventChannelIdentity): Promise<
  { id: number; existing: false } | { id: number; existing: true; row: EventChannelRow }
> {
  let result: any;
  try {
    result = await rockPost('/ContentChannels', {
      Name: title,
      ContentChannelTypeId: 13,
      RequiresApproval: false,
      IsIndexEnabled: true,
      EnablePersonalization: true,
      IsStructuredContent: true,
      ItemsManuallyOrdered: true,
      ...(identity ? { Guid: identity.guid, ForeignGuid: identity.eventId, ForeignId: EVENT_PENDING_FOREIGN_ID, Description: identity.venue ?? '' } : {}),
    });
  } catch (error) {
    if (identity) {
      let row: EventChannelRow | null = null;
      try { row = await readEventChannel(identity.guid); } catch { /* Preserve the POST failure. */ }
      if (row) return { id: Number(row.Id), existing: true, row };
    }
    throw error;
  }
  const id = typeof result === 'number' ? result : (result?.Id || result?.id || Number(result));
  if (!id || isNaN(id)) throw new Error('Failed to retrieve new ContentChannel ID from Rock RMS response');
  return { id, existing: false };
}

/** A transient PATCH failure must not leave a finished channel looking like it is still filling. */
async function clearFillMarker(id: number): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await rockPatch(`/ContentChannels/${id}`, { ForeignId: null });
      return;
    } catch (error) {
      if (attempt >= 3) throw error;
    }
  }
}

export async function withEventFill<T extends { success: boolean }>(
  identity: EventChannelIdentity | undefined,
  id: number,
  fill: () => Promise<T>,
): Promise<T> {
  let completed = false;
  let result: T | undefined;
  try {
    result = await fill();
    completed = true;
    return result;
  } finally {
    if (identity) {
      try {
        await clearFillMarker(id);
      } catch (error) {
        if (completed && result?.success) throw error;
        console.error('Could not clear event fill marker:', error);
      }
    }
  }
}
