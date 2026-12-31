import 'server-only';

import { assertCallerMayWrite } from '@/auth0-hooks/server/callerSession';
import { rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';

export interface EventChannelIdentity {
  guid: string;
  eventId: string;
  fillToken: number;
  venue?: string;
}

export interface EventChannelRow {
  Id: number;
  Name: string;
  ForeignGuid?: string | null;
  ForeignId?: number | string | null;
}

export async function readEventChannel(guid: string): Promise<EventChannelRow | null> {
  const rows = await rockGet('/ContentChannels', {
    $filter: `Guid eq guid'${guid}'`,
    $select: 'Id,Name,ForeignGuid,ForeignId',
    $top: 1,
  }, true, { mustBeList: true }) as EventChannelRow[] | null;
  return rows?.[0] ?? null;
}

export async function postRunsheetChannel(title: string, identity?: EventChannelIdentity): Promise<
  { id: number; existing: false; recovered?: boolean } | { id: number; existing: true; row: EventChannelRow }
> {
  // Outside the try: a refusal is not a failed request, so nothing is looked up or retried.
  assertCallerMayWrite({ method: 'POST', path: '/ContentChannels' });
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
      ...(identity ? { Guid: identity.guid, ForeignGuid: identity.eventId, ForeignId: identity.fillToken, Description: identity.venue ?? '' } : {}),
    });
  } catch (error) {
    if (identity) {
      let row: EventChannelRow | null = null;
      try { row = await readEventChannel(identity.guid); } catch { /* Preserve the POST failure. */ }
      if (row) {
        // A token belongs to this submission, not to the shared event id.
        // Do not fill a channel renamed or moved after the original POST.
        if (row.Name === title && Number(row.ForeignId) === identity.fillToken) {
          return { id: Number(row.Id), existing: false, recovered: true };
        }
        return { id: Number(row.Id), existing: true, row };
      }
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
  assertCallerMayWrite({ method: 'PATCH', path: `/ContentChannels/${id}` });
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
