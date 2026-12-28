'use server';

import { callerRefusal } from '@/server-actions/v3/plan/callerRefusal';
import { z } from 'zod';
import { SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import { formatMinutesToTimeWithSeconds, parseStartTimeFromRunsheetName, parseTimeToMinutes } from '@/lib/runsheetTime';
import { prepDayOffset } from '@/lib/v3/prep/model';
import { isRestrictedPreacherNoteField } from '@/lib/v3/store/redaction';
import { rockDuplicateServiceRunsheet } from '@/server-actions/rockDuplicateServiceRunsheet';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { requireV3ChannelViewAccess } from '@/server-actions/v3/internal/channelAccess';
import { titleStartMinutes } from '@/v3/workspace/heading';
import type { DuplicateServiceInput, DuplicateServiceResult } from '../types';
import { invalidateServiceCaches } from './invalidateService';

const InputSchema = z.object({
  channelId: z.number().int().positive().max(2_147_483_647),
  name: z.string().trim().min(1).max(200),
});

const DUPLICATE_FAILED = 'Could not duplicate this service right now.';

/**
 * The copy starts as far from its event as the source's stored start is from its own, else 1 hour before.
 * Also 1 hour before when no clock says that distance: 13 hours before a morning event reads as another day.
 */
function copiedStart(stored: string | undefined, sourceName: string, name: string): string {
  const from = titleStartMinutes(sourceName);
  const to = titleStartMinutes(name);
  if (!stored?.trim() || from === null || to === null) return parseStartTimeFromRunsheetName(name);
  const start = parseTimeToMinutes(stored);
  const wanted = to + start + prepDayOffset(start, from) - from;
  const clock = (wanted + 24 * 60) % (24 * 60);
  if (clock + prepDayOffset(clock, to) !== wanted) return parseStartTimeFromRunsheetName(name);
  return formatMinutesToTimeWithSeconds(clock);
}

/**
 * Copies a service into a new runsheet. The caller must be able to view the source; the existing
 * duplicate action then requires edit access for the new name's campus before it writes anything.
 * Roster rows are left out (the new service gets its own roster from Rock), and so are the
 * restricted preacher notes and the cross-service sibling key, so a copy never carries them over.
 */
export async function duplicateService(input: DuplicateServiceInput): Promise<DuplicateServiceResult> {
  const parsed = InputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Enter a date and a start time for the new service.' };
  const { channelId, name } = parsed.data;

  const access = await requireV3ChannelViewAccess(channelId);
  if (!access.allowed) return { success: false, error: access.error };

  const refused = callerRefusal({ method: 'POST', path: '/ContentChannels' });
  if (refused) return { success: false, error: refused };

  try {
    const existing = await rockGetAvailableRunsheetChannels(true);
    if (!existing.success) return { success: false, error: DUPLICATE_FAILED };
    if (existing.channels.some((channel) => channel.name.trim().toLowerCase() === name.toLowerCase())) {
      return { success: false, error: 'A service with this name already exists. Choose another date or time.' };
    }

    const source = await rockGetRunsheetDetails(channelId);
    if (!source.success || !source.data) return { success: false, error: source.error || DUPLICATE_FAILED };

    const items = source.data.items.map((item) => ({
      ...item,
      attributeValues: {
        ...Object.fromEntries(Object.entries(item.attributeValues ?? {}).filter(([key]) => !isRestrictedPreacherNoteField(key))),
        [SIBLINGKEY_ATTRIBUTE_KEY]: '',
      },
    }));
    const created = await rockDuplicateServiceRunsheet(
      name,
      13,
      undefined,
      items,
      source.data.columns,
      source.data.subtitle,
      copiedStart(source.data.startTime, source.data.name, name),
      source.data.columnMetadata,
    );
    // A partly created copy is a write too: the lists must show it, so it can be finished or removed.
    if (created.id) invalidateServiceCaches(created.id);
    if (!created.success || !created.id) {
      return { success: false, error: created.error || DUPLICATE_FAILED, ...(created.partial && created.id ? { channelId: created.id } : {}) };
    }
    return { success: true, channelId: created.id };
  } catch (error) {
    console.error('[v3-actions] duplicate failed:', error instanceof Error ? error.message : error);
    return { success: false, error: DUPLICATE_FAILED };
  }
}
