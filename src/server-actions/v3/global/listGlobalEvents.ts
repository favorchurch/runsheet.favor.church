'use server';

import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import {
  canEditGlobalRunsheet,
  globalRosteredOccurrences,
  hasBlanketGlobalView,
} from '@/lib/runsheetChannelAccess';
import { expandIcalOccurrences } from '@/lib/scheduleOccurrences';
import {
  buildGlobalRunsheetTitle,
  formatFavorTimeString,
  globalRunsheetGuid,
  hasActiveFillToken,
  isValidIsoDate,
  parseGlobalChannelCreator,
  type GlobalEventOccurrence,
} from '@/lib/v3/global';
import { campusToday } from '@/lib/v3/schedule/campusTime';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { assertRunsheetViewAccess } from '@/server-actions/runsheetAuthorization';
import { fetchAliasIds, fetchAttendanceRows, hydrateAssignments } from '@/server-actions/v3/roster/rockMyRoster';
import {
  chunk,
  effectiveScheduleFromDate,
  fetchGlobalSchedules,
  globalTitleOwnersOnDate,
  resolveGlobalScheduleTime24,
} from './rockGlobalSchedules';

/** A Global occurrence as listed: with the viewer's rostered role name when Rock names one. */
export type ListedGlobalEvent = GlobalEventOccurrence & { youServeRole?: string };

export interface ListGlobalEventsInput {
  /** Earliest Asia/Manila date (YYYY-MM-DD) to include; defaults to today in Asia/Manila. */
  fromDate?: string;
  /** Maximum occurrences per schedule; defaults to 50. */
  limitPerSchedule?: number;
}

export type ListGlobalEventsResult =
  | {
      ok: true;
      events: ListedGlobalEvent[];
      canCreate: boolean;
      canEdit: boolean;
    }
    | {
      ok: false;
      code: 'unauthorized' | 'forbidden' | 'validation' | 'rock-error';
      error: string;
    };

/**
 * The role the signed-in person is rostered in, per "scheduleId:manilaDate", read from their Group
 * Scheduler assignments (the same read My roster uses). It only decorates the row ("You serve:
 * Prayer Team"): access is decided by the session, so a failed read leaves the role off and the row
 * says "You serve".
 */
async function rosteredRoles(personId: number, keys: Set<string>): Promise<Map<string, string>> {
  const roles = new Map<string, string>();
  const dates = [...keys].map((key) => key.slice(key.indexOf(':') + 1)).sort();
  if (dates.length === 0) return roles;
  try {
    const aliasIds = await fetchAliasIds(personId);
    if (aliasIds.length === 0) return roles;
    const from = dates[0];
    const to = dates[dates.length - 1];
    const assignments = await hydrateAssignments(await fetchAttendanceRows(aliasIds, from, to), { from, to });
    for (const { scheduleId, assignment } of assignments) {
      const key = `${scheduleId}:${assignment.date}`;
      if (scheduleId !== null && keys.has(key) && assignment.role && !roles.has(key)) roles.set(key, assignment.role);
    }
  } catch (error) {
    console.warn('[v3/global] rostered role lookup failed', error instanceof Error ? error.message : error);
  }
  return roles;
}

interface GlobalChannelRow {
  Id: number;
  Name: string;
  Guid?: string | null;
  Description?: string | null;
  ForeignId?: number | string | null;
}

// A channel still carrying a fill token is partially seeded, so it counts as not created yet.
async function fetchChannelsByGuids(guids: string[]): Promise<Map<string, GlobalChannelRow>> {
  const unique = [...new Set(guids.map((g) => g.toLowerCase()))];
  if (unique.length === 0) return new Map();

  const pages = await Promise.all(
    chunk(unique).map((batch) =>
      rockGet(
        '/ContentChannels',
        {
          $filter: `ContentChannelTypeId eq 13 and (${batch.map((g) => `Guid eq guid'${g}'`).join(' or ')})`,
          $select: 'Id,Name,Guid,Description,ForeignId',
          $top: Math.max(batch.length * 5, 100),
        },
        true,
      ) as Promise<GlobalChannelRow[] | null>,
    ),
  );

  const byGuid = new Map<string, GlobalChannelRow>();
  for (const row of pages.flatMap((p) => p || [])) {
    if (hasActiveFillToken(row)) continue;
    if (typeof row.Guid === 'string' && row.Guid.trim()) {
      byGuid.set(row.Guid.trim().toLowerCase(), row);
    }
  }
  return byGuid;
}

async function fetchChannelsByTitles(titles: string[]): Promise<Map<string, GlobalChannelRow>> {
  const unique = [...new Set(titles.map((t) => t.trim()).filter(Boolean))];
  if (unique.length === 0) return new Map();

  const pages = await Promise.all(
    chunk(unique).map((batch) =>
      rockGet(
        '/ContentChannels',
        {
          $filter: `ContentChannelTypeId eq 13 and (${batch.map((t) => `Name eq '${t.replace(/'/g, "''")}'`).join(' or ')})`,
          $select: 'Id,Name,Guid,Description,ForeignId',
          $top: Math.max(batch.length * 5, 100),
        },
        true,
      ) as Promise<GlobalChannelRow[] | null>,
    ),
  );

  const byTitle = new Map<string, GlobalChannelRow>();
  for (const row of pages.flatMap((p) => p || [])) {
    if (hasActiveFillToken(row)) continue;
    if (typeof row.Name === 'string' && row.Name.trim()) {
      byTitle.set(row.Name.trim().toLowerCase(), row);
    }
  }
  return byTitle;
}

/**
 * Lists upcoming Global events (Rock schedules descending from category 644),
 * enforcing server-side Global access:
 * - Editors on >=1 campus (including ALL edit), Group 46 Global Staff, and ALL-tier holders see all Global events.
 * - Volunteers rostered on a specific Global schedule + Manila date see only that occurrence.
 * - Everyone else (and failed roster lookups without blanket Global access) is refused.
 * This is the list behind the Global menu entry, so it does not follow canViewGlobalRunsheet: a
 * campus viewer may open a Global runsheet, and gets no events here that they did not get before.
 */
export async function listGlobalEvents(
  input: ListGlobalEventsInput = {},
): Promise<ListGlobalEventsResult> {
  let session: Awaited<ReturnType<typeof getRockSession>>;
  try {
    session = await getRockSession();
  } catch {
    return { ok: false, code: 'unauthorized', error: 'Unauthorized: Authentication required.' };
  }

  const viewAccess = assertRunsheetViewAccess(session);
  if (!viewAccess.allowed) {
    return { ok: false, code: 'forbidden', error: viewAccess.error || 'You do not have access to runsheets.' };
  }

  const canEdit = canEditGlobalRunsheet(session);
  const blanketView = hasBlanketGlobalView(session);
  const rostered = globalRosteredOccurrences(session);

  if (!blanketView && rostered.length === 0) {
    return { ok: false, code: 'forbidden', error: 'You do not have access to Global runsheets.' };
  }

  const safeInput = input ?? {};
  if (safeInput.fromDate !== undefined && (typeof safeInput.fromDate !== 'string' || !isValidIsoDate(safeInput.fromDate))) {
    return { ok: false, code: 'validation', error: 'Invalid fromDate (expected YYYY-MM-DD in Asia/Manila).' };
  }
  if (
    safeInput.limitPerSchedule !== undefined &&
    (!Number.isSafeInteger(safeInput.limitPerSchedule) || safeInput.limitPerSchedule <= 0)
  ) {
    return { ok: false, code: 'validation', error: 'Invalid limitPerSchedule (expected a positive integer).' };
  }

  try {
    const fromDate = safeInput.fromDate || campusToday('MNL');
    const limitPerSchedule = safeInput.limitPerSchedule ?? 50;
    const schedules = await fetchGlobalSchedules({ activeOnly: true });

    const rosteredKeys = new Set(rostered.map((r) => `${r.scheduleId}:${r.date}`));
    const rosteredScheduleIds = new Set(rostered.map((r) => r.scheduleId));
    const rawOccurrences: Array<{
      scheduleId: number;
      scheduleName: string;
      manilaDate: string;
      manilaTime24: string;
      manilaTimeLabel: string;
      guid: string;
      canonicalTitle: string | null;
      youServe: boolean;
    }> = [];

    for (const schedule of schedules) {
      if (!blanketView && !rosteredScheduleIds.has(schedule.id)) continue;
      const effectiveFrom = effectiveScheduleFromDate(schedule, fromDate);
      const occurrences = expandIcalOccurrences(
        schedule.iCalendarContent,
        effectiveFrom,
        schedule.effectiveEndDate,
        blanketView ? limitPerSchedule : Number.POSITIVE_INFINITY,
      );

      let matchedForSchedule = 0;
      for (const occ of occurrences) {
        if (!blanketView && !rosteredKeys.has(`${schedule.id}:${occ.date}`)) continue;
        if (matchedForSchedule >= limitPerSchedule) break;
        matchedForSchedule += 1;
        const manilaTime24 = resolveGlobalScheduleTime24(schedule, occ.time);
        const manilaTimeLabel = formatFavorTimeString(manilaTime24) || '6PM';
        let canonicalTitle: string | null = null;
        try {
          canonicalTitle = buildGlobalRunsheetTitle(schedule.name, occ.date, manilaTimeLabel);
        } catch {
          canonicalTitle = null;
        }
        rawOccurrences.push({
          scheduleId: schedule.id,
          scheduleName: schedule.name,
          manilaDate: occ.date,
          manilaTime24,
          manilaTimeLabel,
          guid: globalRunsheetGuid(schedule.id, occ.date),
          canonicalTitle,
          youServe: rosteredKeys.has(`${schedule.id}:${occ.date}`),
        });
      }
    }

    const servedKeys = new Set(rawOccurrences.filter((o) => o.youServe).map((o) => `${o.scheduleId}:${o.manilaDate}`));
    const [roles, existingByGuid] = await Promise.all([
      rosteredRoles(session.personId, servedKeys),
      fetchChannelsByGuids(rawOccurrences.map((o) => o.guid)),
    ]);

    // The canonical title omits the schedule id: never link an occurrence by title when
    // another Global schedule produces the same title on the same Manila date.
    const ownersByDate = new Map<string, Map<string, Set<number>>>();
    const isTitleAmbiguous = (o: { manilaDate: string; canonicalTitle: string | null }) => {
      if (!o.canonicalTitle) return true;
      let owners = ownersByDate.get(o.manilaDate);
      if (!owners) {
        owners = globalTitleOwnersOnDate(schedules, o.manilaDate);
        ownersByDate.set(o.manilaDate, owners);
      }
      return (owners.get(o.canonicalTitle.toLowerCase())?.size ?? 0) > 1;
    };
    const titleLinkable = new Set(
      rawOccurrences
        .filter((o) => !existingByGuid.has(o.guid.toLowerCase()) && !isTitleAmbiguous(o))
        .map((o) => o.guid),
    );
    const missingTitles = rawOccurrences
      .filter((o) => titleLinkable.has(o.guid))
      .map((o) => o.canonicalTitle as string);
    const existingByTitle = await fetchChannelsByTitles(missingTitles);

    const events: ListedGlobalEvent[] = rawOccurrences
      .map(({ canonicalTitle, ...occ }) => {
        const existing =
          existingByGuid.get(occ.guid.toLowerCase()) ??
          (canonicalTitle && titleLinkable.has(occ.guid)
            ? existingByTitle.get(canonicalTitle.toLowerCase())
            : undefined) ??
          null;
        return {
          ...occ,
          runsheetId: existing ? Number(existing.Id) : null,
          runsheetTitle: existing ? existing.Name : null,
          createdBy: existing ? parseGlobalChannelCreator(existing.Description) : null,
          canEdit,
          ...(occ.youServe && roles.has(`${occ.scheduleId}:${occ.manilaDate}`)
            ? { youServeRole: roles.get(`${occ.scheduleId}:${occ.manilaDate}`) }
            : {}),
        };
      })
      .sort(
        (a, b) =>
          a.manilaDate.localeCompare(b.manilaDate) ||
          a.manilaTime24.localeCompare(b.manilaTime24) ||
          a.scheduleName.localeCompare(b.scheduleName),
      );

    return { ok: true, events, canCreate: canEdit, canEdit };
  } catch (error) {
    console.error('[v3/global] listGlobalEvents failed', error instanceof Error ? error.message : error);
    return { ok: false, code: 'rock-error', error: 'Could not load Global events from Rock. Try again.' };
  }
}
