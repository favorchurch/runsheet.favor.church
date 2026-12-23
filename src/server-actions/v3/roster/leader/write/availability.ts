import 'server-only';

import { blackoutOn, compareConflicts, cellStatus, servicesClash, type ExclusionRow } from '@/lib/v3/roster/leader/leaderRules';
import type { LeaderTeam, LookupNotice, PickerBlackout, PickerConflict } from '@/lib/v3/roster/leader/leaderTypes';
import { scheduleClock, scheduleFromRow, scheduleRunsOn, type ScheduleRecord } from '@/lib/v3/roster/leader/scheduleDates';
import { addIsoDays, campusTimeZone, isoDatePart } from '@/lib/v3/roster/rosterModel';
import { readByIds, readSoft } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { WRITE_BLACKOUT, WRITE_CONFLICT } from '@/lib/v3/roster/leader/write/writeMessages';
import type { LeaderWriteFailure } from '@/lib/v3/roster/leader/write/writeTypes';
import { resolveGroupCampuses } from '@/server-actions/v3/roster/leader/scope/groupCampus';

export interface AvailabilityTarget {
  scheduleId: number;
  date: string;
  startTime: string | null;
  endTime: string | null;
  timeZone: string;
}

export interface Availability {
  blackout: PickerBlackout | null;
  /** Other live assignments that overlap the service. Empty when the person is blacked out. */
  conflicts: PickerConflict[];
}

/**
 * Whether one person can take a service, read fresh from Rock immediately
 * before a write: Rock's scheduler blackouts (they refuse) and their other live
 * assignments that overlap the service (they warn, and refuse without an
 * explicit override). `ignore` holds attendance ids that do not count, such as
 * the entry being moved or the one being confirmed. The same rules as the
 * picker's marks, for one person.
 */
export async function checkAvailability(
  team: LeaderTeam,
  aliasIds: readonly number[],
  target: AvailabilityTarget,
  ignore: ReadonlySet<number>,
): Promise<Availability> {
  const aliasSet = new Set(aliasIds);
  const [exclusions, assignments] = await Promise.all([
    readByIds('/PersonScheduleExclusions', [...aliasSet], 'Id,PersonAliasId,StartDate,EndDate,Title,GroupId', {
      property: 'PersonAliasId',
      extraFilter: `StartDate le datetime'${target.date}T00:00:00'`,
      noCache: true,
    }) as Promise<ExclusionRow[]>,
    liveAssignmentsOn(target.date, aliasSet, ignore),
  ]);
  const blackout = blackoutOn(exclusions, aliasSet, target.date, team.groupId);
  if (blackout) return { blackout, conflicts: [] };
  return { blackout: null, conflicts: await overlapping(team, target, assignments) };
}

/** The refusal for a blackout, or for a conflict the request did not override. Null when the person can take the service. */
export function availabilityFailure(availability: Availability, overrideConflicts: boolean | undefined): LeaderWriteFailure | null {
  if (availability.blackout) {
    return { ok: false, kind: 'blackout', error: WRITE_BLACKOUT(availability.blackout.reason), reason: availability.blackout.reason };
  }
  if (availability.conflicts.length > 0 && overrideConflicts !== true) {
    return { ok: false, kind: 'conflict', error: WRITE_CONFLICT, conflicts: availability.conflicts };
  }
  return null;
}

interface LiveAssignment {
  attendanceId: number;
  groupId: number;
  locationId: number;
  scheduleId: number;
  status: 'needs-response' | 'confirmed';
}

/**
 * The aliases' live (not declined, not removed) assignments on one date. The
 * window is padded a day each side because Rock overwrites an attendance's
 * StartDateTime with the check-in time, so the occurrence date decides.
 */
async function liveAssignmentsOn(date: string, aliasSet: ReadonlySet<number>, ignore: ReadonlySet<number>): Promise<LiveAssignment[]> {
  if (aliasSet.size === 0) return [];
  const rows = await readByIds('/Attendances', [...aliasSet], 'Id,OccurrenceId,PersonAliasId,RSVP,RequestedToAttend,ScheduledToAttend', {
    property: 'PersonAliasId',
    extraFilter: `StartDateTime ge datetime'${addIsoDays(date, -1)}T00:00:00' and StartDateTime lt datetime'${addIsoDays(date, 2)}T00:00:00'`,
    noCache: true,
  });
  const live = rows
    .filter((r) => aliasSet.has(Number(r.PersonAliasId)) && !ignore.has(Number(r.Id)))
    .map((row) => ({ row, status: cellStatus(row) }))
    .filter((r): r is { row: any; status: 'needs-response' | 'confirmed' } => r.status === 'needs-response' || r.status === 'confirmed');
  const occurrences = await readByIds('/AttendanceOccurrences', live.map((r) => Number(r.row.OccurrenceId)), 'Id,GroupId,LocationId,ScheduleId,OccurrenceDate', { noCache: true });
  const occurrenceById = new Map<number, any>(occurrences.map((o) => [Number(o.Id), o]));
  const out: LiveAssignment[] = [];
  for (const { row, status } of live) {
    const occurrence = occurrenceById.get(Number(row.OccurrenceId));
    if (!occurrence || occurrence.ScheduleId == null || isoDatePart(occurrence.OccurrenceDate) !== date) continue;
    out.push({
      attendanceId: Number(row.Id),
      groupId: Number(occurrence.GroupId),
      locationId: Number(occurrence.LocationId),
      scheduleId: Number(occurrence.ScheduleId),
      status,
    });
  }
  return out;
}

/** The assignments whose service overlaps the target, with enough to name them. */
async function overlapping(team: LeaderTeam, target: AvailabilityTarget, assignments: LiveAssignment[]): Promise<PickerConflict[]> {
  if (assignments.length === 0) return [];
  const notices: LookupNotice[] = [];
  const [groups, scheduleRows] = await Promise.all([
    readByIds('/Groups', assignments.map((r) => r.groupId), 'Id,Name,CampusId,ParentGroupId'),
    readByIds('/Schedules', assignments.map((r) => r.scheduleId), 'Id,Name,IsActive,iCalendarContent,WeeklyTimeOfDay,EffectiveStartDate,EffectiveEndDate', { noCache: true }),
  ]);
  const locations = await readSoft('/Locations', notices, () => readByIds('/Locations', assignments.map((r) => r.locationId), 'Id,Name'), [] as any[]);
  const groupById = new Map<number, any>(groups.map((g) => [Number(g.Id), g]));
  const campusByGroup = await resolveGroupCampuses(groups);
  const locationName = new Map<number, string>(locations.map((l) => [Number(l.Id), String(l.Name || '').trim()]));
  const scheduleById = new Map<number, ScheduleRecord>();
  for (const row of scheduleRows) {
    const schedule = scheduleFromRow(row);
    if (schedule) scheduleById.set(schedule.id, schedule);
  }

  const conflicts: PickerConflict[] = [];
  for (const row of assignments) {
    const schedule = scheduleById.get(row.scheduleId);
    // A service that no longer runs on that date (switched off, or the date excluded) holds nobody.
    if (!schedule || !scheduleRunsOn(schedule, target.date)) continue;
    const campus = campusByGroup.get(row.groupId) ?? null;
    const clock = scheduleClock(schedule);
    const { clash, sameService } = servicesClash(
      { scheduleId: target.scheduleId, date: target.date, startTime: target.startTime, endTime: target.endTime, timeZone: target.timeZone },
      { scheduleId: row.scheduleId, date: target.date, ...clock, timeZone: campusTimeZone(campus) },
    );
    if (!clash) continue;
    conflicts.push({
      attendanceId: row.attendanceId,
      sameService,
      sameTeam: row.groupId === team.groupId,
      team: String(groupById.get(row.groupId)?.Name || '').trim(),
      role: locationName.get(row.locationId) ?? '',
      service: schedule.name,
      campus,
      date: target.date,
      ...clock,
      status: row.status,
    });
  }
  return conflicts.sort(compareConflicts);
}
