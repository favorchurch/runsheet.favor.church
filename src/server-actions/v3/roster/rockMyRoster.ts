import 'server-only';

import { callerWantsFreshReads } from '@/auth0-hooks/server/callerSession';

import { isMasterTemplateName } from '@/lib/runsheetTemplate';
import { ROCK_CAMPUS_CODES } from '@/lib/rosterAccess';
import { canViewRunsheetChannel, type ChannelAccessSession } from '@/lib/runsheetChannelAccess';
import { scheduleStartTime } from '@/lib/scheduleOccurrences';
import { excludedDates, scheduleAllowsRosterDate, scheduleFromRow } from '@/lib/v3/roster/leader/scheduleDates';
import {
  addIsoDays,
  assignmentSlotKey,
  assignmentStatus,
  campusTimeZone,
  campusToday,
  channelSlotKey,
  clockTime,
  compareAssignments,
  declineReasonsFor,
  icalEndTime,
  isoDatePart,
  parseIdList,
  pickRunsheet,
  type DeclineReasonOption,
  type MyAssignment,
} from '@/lib/v3/roster/rosterModel';
import { rockGet } from '@/server-actions/internal/rockFetch';
import { fetchGrowSchedules } from '@/server-actions/internal/rockGrowSchedules';
import { fetchKidsScheduleIds } from '@/server-actions/internal/rockKidsSchedules';

/**
 * Rock DefinedType "Group Schedule Decline Reason"
 * (Guid 70C9F9C4-20CC-43DD-888D-9243853A0E52), Id 76 on production, read
 * 2026-12-13. Preview is restored from production, so the Id matches there.
 */
export const DECLINE_REASON_DEFINED_TYPE_ID = 76;
const RUNSHEET_CONTENT_CHANNEL_TYPE_ID = 13;

/**
 * Rock's OData rejects expression trees over 100 nodes, so id lists are read
 * in chunks (as in internal/rockRosterQueries).
 */
const OR_CHUNK_SIZE = 10;
const orFilter = (property: string, ids: number[]) => ids.map((id) => `${property} eq ${id}`).join(' or ');

/**
 * Rock's REST OData returns no continuation link, so every list read pages
 * itself by key: `Id asc` order, `$top`, and `Id gt <last id>` for the next
 * page, until a short page. Keyset paging cannot skip a row when an earlier
 * one is deleted mid-read. More than MAX_PAGES full pages throws instead of
 * returning a silently partial list, so callers fail closed (an error, never
 * a missing assignment).
 */
export const PAGE_SIZE = 500;
export const MAX_PAGES = 20;

export class RockPagingLimitError extends Error {
  constructor(path: string) {
    super(`Rock read of ${path} passed ${PAGE_SIZE * MAX_PAGES} rows`);
    this.name = 'RockPagingLimitError';
  }
}

async function readAllPages(
  path: string,
  params: { $filter: string; $select: string },
  noCache?: boolean,
): Promise<any[]> {
  const rows: any[] = [];
  let lastId: number | null = null;
  for (let page = 0; page <= MAX_PAGES; page++) {
    const filter: string = lastId === null ? params.$filter : `(${params.$filter}) and Id gt ${lastId}`;
    const batch = ((await rockGet(
      path,
      { $filter: filter, $select: params.$select, $orderby: 'Id asc', $top: PAGE_SIZE },
      noCache,
      { mustBeList: true },
    )) || []) as any[];
    if (batch.length === 0) return rows;
    if (page === MAX_PAGES) throw new RockPagingLimitError(path);
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
    const next = Number(batch[batch.length - 1]?.Id);
    // A page without a rising Id cannot be continued safely.
    if (!Number.isInteger(next) || (lastId !== null && next <= lastId)) throw new RockPagingLimitError(path);
    lastId = next;
  }
  throw new RockPagingLimitError(path);
}

async function readChunked(
  path: string,
  ids: number[],
  select: string,
  options: { property?: string; extraFilter?: string; noCache?: boolean } = {},
): Promise<any[]> {
  const unique = [...new Set(ids)].filter((id) => Number.isInteger(id) && id > 0);
  const property = options.property ?? 'Id';
  const batches: number[][] = [];
  for (let i = 0; i < unique.length; i += OR_CHUNK_SIZE) batches.push(unique.slice(i, i + OR_CHUNK_SIZE));
  const pages = await Promise.all(
    batches.map((batch) =>
      readAllPages(
        path,
        {
          $filter: options.extraFilter
            ? `(${orFilter(property, batch)}) and ${options.extraFilter}`
            : orFilter(property, batch),
          $select: select,
        },
        options.noCache,
      ),
    ),
  );
  return pages.flat();
}

const ATTENDANCE_SELECT =
  'Id,OccurrenceId,PersonAliasId,RSVP,RequestedToAttend,ScheduledToAttend,DeclineReasonValueId,StartDateTime';

export interface AttendanceRow {
  Id: number;
  OccurrenceId: number;
  PersonAliasId: number;
  RSVP: unknown;
  RequestedToAttend?: boolean;
  ScheduledToAttend?: boolean;
  DeclineReasonValueId?: number | null;
  StartDateTime?: string;
}

/**
 * Every PersonAlias of the signed-in person. Read uncached: a merge moves
 * aliases between people, and these ids decide whose attendances may be read
 * and answered.
 */
export async function fetchAliasIds(personId: number): Promise<number[]> {
  if (!Number.isInteger(personId) || personId <= 0) return [];
  const rows = (await readAllPages(
    '/PersonAlias',
    { $filter: `PersonId eq ${personId}`, $select: 'Id,PersonId' },
    true,
  )) as Array<{ Id: number; PersonId: number }>;
  // Re-checked in memory so a malformed reply can never widen the set.
  return rows.filter((r) => Number(r.PersonId) === personId).map((r) => Number(r.Id)).filter((id) => id > 0);
}

/**
 * Attendances for the given aliases whose start falls in the window. The
 * window is padded one day each side because Rock overwrites StartDateTime
 * with the check-in time; the occurrence date decides membership afterwards.
 * The scheduler flags are not filtered here: a decline can clear both of
 * them, and RSVP cannot be filtered over OData, so `assignmentStatus` sorts
 * assignments from plain check-ins in memory.
 */
export async function fetchAttendanceRows(aliasIds: number[], from: string, to: string): Promise<AttendanceRow[]> {
  const window = [
    `StartDateTime ge datetime'${addIsoDays(from, -1)}T00:00:00'`,
    `StartDateTime lt datetime'${addIsoDays(to, 2)}T00:00:00'`,
  ].join(' and ');
  const rows = (await readChunked('/Attendances', aliasIds, ATTENDANCE_SELECT, {
    property: 'PersonAliasId',
    extraFilter: window,
    noCache: true,
  })) as AttendanceRow[];
  const allowed = new Set(aliasIds);
  return rows.filter((row) => allowed.has(Number(row.PersonAliasId)));
}

/** One attendance, uncached, or null when Rock has no such row. */
export async function fetchAttendanceRow(attendanceId: number): Promise<AttendanceRow | null> {
  const rows = (await rockGet(
    '/Attendances',
    { $filter: `Id eq ${attendanceId}`, $select: ATTENDANCE_SELECT, $top: 1 },
    true,
  )) as AttendanceRow[] | null;
  const row = (rows || [])[0];
  return row && Number(row.Id) === attendanceId ? row : null;
}

async function fetchDeclineReasons(): Promise<DeclineReasonOption[]> {
  const rows = (await readAllPages('/DefinedValues', {
    $filter: `DefinedTypeId eq ${DECLINE_REASON_DEFINED_TYPE_ID} and IsActive eq true`,
    $select: 'Id,Value,Order',
  })) as Array<{ Id: number; Value: string; Order?: number }>;
  return rows
    .sort((a, b) => (a.Order ?? 0) - (b.Order ?? 0))
    .map((r) => ({ id: Number(r.Id), label: String(r.Value || '').trim() }))
    .filter((r) => r.id > 0 && r.label);
}

/** How long a controller that refused the key is skipped. A new Rock grant shows up within this time. */
export const REFUSED_LOOKUP_TTL_MS = 10 * 60_000;

/** Controllers that refused the app's own key, per server instance. The key is shared, so this is never about a person. */
const refusedUntil = new Map<string, number>();

export function clearRefusedLookupsForTests(): void {
  refusedUntil.clear();
}

/**
 * A read that only decorates an assignment (role name, place, decline-reason
 * labels). The runsheet's Rock REST key can be refused (401) on these
 * controllers while the assignment itself reads fine, and one refused lookup
 * must not blank the whole roster. A failure is logged and the fallback used;
 * the attendance, occurrence and group reads stay fail-closed. A 401 is
 * remembered for a while, so each roster load does not repeat a call Rock will
 * refuse; any other failure is tried again next time.
 */
async function readOptional<T>(path: string, label: string, read: () => Promise<T>, fallback: T): Promise<T> {
  const fresh = callerWantsFreshReads();
  if (!fresh && (refusedUntil.get(path) ?? 0) > Date.now()) return fallback;
  try {
    return await read();
  } catch (error) {
    if (!fresh && error instanceof Error && /^Rock API error: 401\b/.test(error.message)) {
      refusedUntil.set(path, Date.now() + REFUSED_LOOKUP_TTL_MS);
    }
    console.warn(`[v3-roster] optional lookup unavailable: ${label}`, error instanceof Error ? error.message.slice(0, 80) : error);
    return fallback;
  }
}

/** An assignment before the runsheet link is resolved, plus what linking needs. */
export interface HydratedAssignment {
  assignment: MyAssignment;
  /** The Rock group (team) of the occurrence, the one a roster write lock is taken for. */
  groupId: number | null;
  scheduleId: number | null;
  /** `HH:MM:SS` start for the roster key. */
  startSignature: string | null;
}

/**
 * Turns attendance rows into assignments: occurrence date, schedule times,
 * team, role, venue, campus and the team's decline-reason rule. Rows that are
 * no longer assignments, or whose occurrence date is outside `[from, to]`
 * when a window is given, are dropped. Explicitly inactive or excluded upcoming
 * occurrences are also dropped; historical or unverifiable eligibility is retained.
 * `countOnly` leaves out the reads that only describe an assignment (place, decline reasons).
 */
export async function hydrateAssignments(
  rows: AttendanceRow[],
  window?: { from: string; to: string },
  now = new Date(),
  { countOnly = false }: { countOnly?: boolean } = {},
): Promise<HydratedAssignment[]> {
  const live = rows.filter((row) => assignmentStatus(row) !== null);
  if (live.length === 0) return [];

  const occurrences = await readChunked(
    '/AttendanceOccurrences',
    live.map((r) => Number(r.OccurrenceId)),
    'Id,GroupId,LocationId,ScheduleId,OccurrenceDate,DeclineReasonValueIds',
    { noCache: true },
  );
  const occurrenceById = new Map<number, any>(occurrences.map((o) => [Number(o.Id), o]));

  const [groups, locations, schedules, reasons] = await Promise.all([
    readChunked('/Groups', occurrences.map((o) => Number(o.GroupId)), 'Id,Name,GroupTypeId,CampusId'),
    countOnly ? [] : readOptional('/Locations', 'locations', () => readChunked('/Locations', occurrences.map((o) => Number(o.LocationId)), 'Id,Name,ParentLocationId'), [] as any[]),
    readChunked(
      '/Schedules',
      occurrences.map((o) => Number(o.ScheduleId)),
      'Id,Name,IsActive,iCalendarContent,WeeklyTimeOfDay,EffectiveStartDate,EffectiveEndDate',
      // Rock can edit its schedule independently; a roster refresh must not
      // revive a cancelled assignment using stale schedule metadata.
      { noCache: true },
    ),
    countOnly ? [] : readOptional('/DefinedValues', 'decline reasons', fetchDeclineReasons, [] as DeclineReasonOption[]),
  ]);
  const groupById = new Map<number, any>(groups.map((g) => [Number(g.Id), g]));
  const locationById = new Map<number, any>(locations.map((l) => [Number(l.Id), l]));
  const scheduleById = new Map(
    schedules.map(scheduleFromRow).filter((s) => s !== null)
      .map((schedule) => [schedule.id, { schedule, excluded: excludedDates(schedule.iCalendarContent) }]),
  );

  const [groupTypes, parents] = await Promise.all([
    countOnly ? [] : readChunked('/GroupTypes', groups.map((g) => Number(g.GroupTypeId)), 'Id,RequiresReasonIfDeclineSchedule'),
    readOptional('/Locations', 'parent locations', () => readChunked('/Locations', locations.map((l) => Number(l.ParentLocationId)), 'Id,Name'), [] as any[]),
  ]);
  const requiresReasonByType = new Map<number, boolean>(
    groupTypes.map((t) => [Number(t.Id), t.RequiresReasonIfDeclineSchedule === true]),
  );
  const parentNameById = new Map<number, string>(parents.map((p) => [Number(p.Id), String(p.Name || '')]));

  const out: HydratedAssignment[] = [];
  const todayByCampus = new Map<string | null, string>();
  for (const row of live) {
    const status = assignmentStatus(row)!;
    const occurrence = occurrenceById.get(Number(row.OccurrenceId));
    const occurrenceDate = isoDatePart(occurrence?.OccurrenceDate);
    const date = occurrenceDate ?? isoDatePart(row.StartDateTime);
    if (!date) continue;
    if (window && (date < window.from || date > window.to)) continue;

    const group = groupById.get(Number(occurrence?.GroupId));
    const location = locationById.get(Number(occurrence?.LocationId));
    const scheduleId = occurrence?.ScheduleId != null ? Number(occurrence.ScheduleId) : null;
    const eligibility = scheduleId !== null ? scheduleById.get(scheduleId) : undefined;
    const schedule = eligibility?.schedule;
    const campus = group?.CampusId != null ? ROCK_CAMPUS_CODES[Number(group.CampusId)] ?? null : null;
    if (occurrenceDate && eligibility) {
      let today = todayByCampus.get(campus);
      if (today === undefined) {
        today = campusToday(campus, now);
        todayByCampus.set(campus, today);
      }
      // Never turn an attendance check-in timestamp into a cancellation date.
      if (occurrenceDate >= today && !scheduleAllowsRosterDate(eligibility.schedule, occurrenceDate, eligibility.excluded)) continue;
    }
    // The schedule's own clock is the campus-local service time. The
    // attendance StartDateTime is only a fallback: check-in overwrites it.
    const startSignature =
      scheduleStartTime(schedule?.iCalendarContent, schedule?.weeklyTimeOfDay) ??
      (/T(\d{2}:\d{2}:\d{2})/.exec(String(row.StartDateTime || ''))?.[1] || null);
    const parentId = location?.ParentLocationId != null ? Number(location.ParentLocationId) : null;

    out.push({
      groupId: occurrence?.GroupId != null ? Number(occurrence.GroupId) : null,
      scheduleId,
      startSignature,
      assignment: {
        attendanceId: Number(row.Id),
        date,
        startTime: clockTime(startSignature),
        endTime: icalEndTime(schedule?.iCalendarContent),
        callTime: null,
        campus,
        timeZone: campusTimeZone(campus),
        service: schedule?.name ?? '',
        role: String(location?.Name || '').trim(),
        team: String(group?.Name || '').trim(),
        place: (parentId !== null && parentNameById.get(parentId)?.trim()) || null,
        status,
        requiresDeclineReason: requiresReasonByType.get(Number(group?.GroupTypeId)) === true,
        declineReasons: declineReasonsFor(reasons, parseIdList(occurrence?.DeclineReasonValueIds)),
        declineReasonId:
          status === 'declined' && row.DeclineReasonValueId != null ? Number(row.DeclineReasonValueId) : null,
        runsheet: null,
      },
    });
  }
  return out;
}

/** The runsheets an assignment may be linked to, and the schedule ids that key them. */
export interface RunsheetIndex {
  viewableBySlot: Map<string, { channelId: number; title: string }[]>;
  growScheduleIds: Set<number>;
  kidsScheduleIds: Set<number>;
}

/**
 * Reads the runsheet channels and schedule ids that attachRunsheets matches
 * against. Depends only on the session, so it can load while the attendances
 * are being read. Channels the caller may not view are dropped here, before
 * matching, so nothing about them (title or id) can reach the result.
 */
export async function loadRunsheetIndex(session: ChannelAccessSession): Promise<RunsheetIndex> {
  const [channels, growSchedules, kidsScheduleIds] = await Promise.all([
    readAllPages('/ContentChannels', {
      $filter: `ContentChannelTypeId eq ${RUNSHEET_CONTENT_CHANNEL_TYPE_ID}`,
      $select: 'Id,Name,ContentChannelTypeId',
    }) as Promise<Array<{ Id: number; Name: string; ContentChannelTypeId?: number }>>,
    fetchGrowSchedules(),
    fetchKidsScheduleIds(),
  ]);

  const viewableBySlot = new Map<string, { channelId: number; title: string }[]>();
  // Newest first, so the fallback pick in a slot is the most recent runsheet.
  for (const channel of [...channels].reverse()) {
    const title = typeof channel?.Name === 'string' ? channel.Name : '';
    if (!title || channel.ContentChannelTypeId !== RUNSHEET_CONTENT_CHANNEL_TYPE_ID) continue;
    if (isMasterTemplateName(title)) continue;
    if (!canViewRunsheetChannel(session, title, growSchedules)) continue;
    const key = channelSlotKey(title, growSchedules);
    if (!key) continue;
    const list = viewableBySlot.get(key) ?? [];
    list.push({ channelId: Number(channel.Id), title });
    viewableBySlot.set(key, list);
  }

  return {
    viewableBySlot,
    growScheduleIds: new Set(growSchedules.map((s) => s.id)),
    kidsScheduleIds,
  };
}

/** Attaches a runsheet only when one exists for the assignment's slot. */
export function attachRunsheets(hydrated: HydratedAssignment[], index: RunsheetIndex): MyAssignment[] {
  return hydrated.map(({ assignment, scheduleId, startSignature }) => {
    const key = assignmentSlotKey({
      campus: assignment.campus,
      date: assignment.date,
      startTime: startSignature,
      scheduleId,
      growScheduleIds: index.growScheduleIds,
      kidsScheduleIds: index.kidsScheduleIds,
    });
    const runsheet = key ? pickRunsheet(index.viewableBySlot.get(key) ?? [], assignment.service) : null;
    return { ...assignment, runsheet };
  });
}

export function sortAssignments(assignments: MyAssignment[]): MyAssignment[] {
  return [...assignments].sort(compareAssignments);
}
