'use server';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import { rockGetAvailableRunsheetChannels } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { ALL_CAMPUSES, RUNSHEET_CAMPUS_CODES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import { runsheetViewCampusScope } from '@/lib/runsheetChannelAccess';
import { GROW_SCHEDULE_CATEGORY_ID } from '@/lib/growRunsheets';
import { expandIcalOccurrences } from '@/lib/scheduleOccurrences';
import {
  CAMPUS_EVENT_SCHEDULE_ROOT_IDS,
  descendantCategoryIds,
  SCHEDULE_CATEGORY_ENTITY_TYPE_ID,
} from '@/lib/scheduleCategoryTree';
import {
  findEventMatches,
  getCampusTodayIso,
  parseCampusLocalIsoDate,
  type EventMatch,
  type RockEventOccurrenceInput,
} from '@/lib/runsheetEvents';

export interface RockSearchEventsInput {
  campus: RunsheetCampusCode;
  query: string;
  /** Target date in any form `parseCampusLocalIsoDate` accepts. */
  date?: string;
  limit?: number;
}

export interface RockSearchEventsResult {
  success: boolean;
  matches: EventMatch[];
  error?: string;
}

const DEFAULT_LIMIT = 20;
const MAX_QUERY_LENGTH = 200;
/** Occurrences kept per schedule, so a weekly rule cannot flood the results. */
const OCCURRENCES_PER_SCHEDULE = 60;
/** With a target date, Rock occurrences further than this from it are dropped. */
const DATE_WINDOW_DAYS = 31;
const CAMPUS_DENIAL = 'You are not authorized for this runsheet campus.';

function shiftIsoDate(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Upcoming occurrences of the active Rock Schedules filed under the campus's
 * event schedule root (Grow Courses excluded: they have their own flow).
 * Read-only: GETs only.
 */
async function fetchCampusEventOccurrences(
  campus: RunsheetCampusCode,
  targetIsoDate: string | null,
): Promise<RockEventOccurrenceInput[]> {
  const categoryRows = (await rockGet('/Categories', {
    $filter: `EntityTypeId eq ${SCHEDULE_CATEGORY_ENTITY_TYPE_ID}`,
    $select: 'Id,ParentCategoryId',
    $top: 1000,
  }, undefined, { mustBeList: true })) as Array<{ Id: number; ParentCategoryId: number | null }> | null;

  const tree = (categoryRows || []).map((c) => ({ id: Number(c.Id), parentId: c.ParentCategoryId ?? null }));
  const growIds = new Set(descendantCategoryIds(tree, GROW_SCHEDULE_CATEGORY_ID));
  const categoryIds = descendantCategoryIds(tree, CAMPUS_EVENT_SCHEDULE_ROOT_IDS[campus]).filter(
    (id) => !growIds.has(id),
  );
  if (categoryIds.length === 0) return [];

  const schedules = (await rockGet('/Schedules', {
    $filter: `IsActive eq true and (${categoryIds.map((id) => `CategoryId eq ${id}`).join(' or ')})`,
    $select: 'Id,Name,CategoryId,iCalendarContent,EffectiveEndDate',
    $orderby: 'Name asc',
  }, undefined, { mustBeList: true })) as Array<{ Id: number; Name: string; iCalendarContent?: string; EffectiveEndDate?: string | null }> | null;

  const today = getCampusTodayIso(campus);
  const windowStart = targetIsoDate ? shiftIsoDate(targetIsoDate, -DATE_WINDOW_DAYS) : null;
  const windowEnd = targetIsoDate ? shiftIsoDate(targetIsoDate, DATE_WINDOW_DAYS) : null;
  // From today on; around the target date when one is given (a past target
  // still searches its own window).
  const start = windowStart && (targetIsoDate! < today || windowStart > today) ? windowStart : today;

  const occurrences: RockEventOccurrenceInput[] = [];
  for (const s of schedules || []) {
    if (!s.iCalendarContent || typeof s.Name !== 'string') continue;
    for (const occ of expandIcalOccurrences(s.iCalendarContent, start, s.EffectiveEndDate, OCCURRENCES_PER_SCHEDULE)) {
      if (windowEnd && occ.date > windowEnd) break;
      occurrences.push({
        scheduleId: Number(s.Id),
        name: s.Name,
        date: occ.date,
        time: occ.time,
        campus,
        venue: null,
      });
    }
  }
  return occurrences;
}

/**
 * Finds events matching a title and/or date for one campus: Runsheet events
 * the caller can already see first, then that campus's Rock event schedule
 * occurrences (read-only). Issues only GETs.
 */
export async function rockSearchEvents(input: RockSearchEventsInput): Promise<RockSearchEventsResult> {
  try {
    const session = await getRockSession();
    const access = assertRunsheetViewAccess(session);
    if (!access.allowed) return { success: false, matches: [], error: access.error };

    const campus = input?.campus;
    if (!(RUNSHEET_CAMPUS_CODES as readonly string[]).includes(campus)) {
      return { success: false, matches: [], error: 'Invalid campus.' };
    }

    const scope = runsheetViewCampusScope(session);
    if (!scope.includes(ALL_CAMPUSES) && !scope.includes(campus)) {
      return { success: false, matches: [], error: CAMPUS_DENIAL };
    }

    const query = String(input.query ?? '').slice(0, MAX_QUERY_LENGTH);
    const targetIsoDate = input.date ? parseCampusLocalIsoDate(input.date, campus) : null;
    if (input.date && !targetIsoDate) {
      return { success: false, matches: [], error: 'Invalid event date.' };
    }

    // Runsheet channels go through the existing view filters (campus
    // isolation, Grow and roster rules, master templates excluded).
    const [channels, rockOccurrences] = await Promise.all([
      rockGetAvailableRunsheetChannels(false),
      fetchCampusEventOccurrences(campus, targetIsoDate),
    ]);
    if (!channels.success) {
      return { success: false, matches: [], error: channels.error || 'Failed to search events.' };
    }

    const limit = Number.isInteger(input.limit) && input.limit! > 0 ? Math.min(input.limit!, 100) : DEFAULT_LIMIT;
    const matches = findEventMatches({
      campus,
      query,
      date: targetIsoDate ?? undefined,
      runsheetChannels: channels.channels,
      rockOccurrences,
      limit,
    });

    return { success: true, matches };
  } catch (err) {
    console.error('Error searching events:', err instanceof Error ? err.message : err);
    return { success: false, matches: [], error: 'Failed to search events.' };
  }
}
