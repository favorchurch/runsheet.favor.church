import 'server-only';

import { cellStatus } from '@/lib/v3/roster/leader/leaderRules';
import type { AttendanceLite } from '@/lib/v3/roster/leader/write/writeRules';
import { addIsoDays, isoDatePart } from '@/lib/v3/roster/rosterModel';
import { readAll, readByIds, rockRead } from '@/server-actions/v3/roster/leader/read/leaderRockReads';

export const ATTENDANCE_SELECT = 'Id,OccurrenceId,PersonAliasId,RSVP,RequestedToAttend,ScheduledToAttend,DeclineReasonValueId';

export interface Slot {
  locationId: number;
  scheduleId: number;
  date: string;
}

export const toLite = (row: any): AttendanceLite => ({
  attendanceId: Number(row.Id),
  occurrenceId: Number(row.OccurrenceId),
  aliasId: Number(row.PersonAliasId),
  status: cellStatus(row),
});

/**
 * Every attendance in one cell (team, position, service, date), uncached. Rock
 * can hold more than one occurrence row for a slot, and they share the cell.
 */
export async function readCell(groupId: number, slot: Slot): Promise<{ occurrenceIds: number[]; attendances: AttendanceLite[] }> {
  const rows = await readAll(
    '/AttendanceOccurrences',
    {
      filter: [
        `GroupId eq ${groupId}`,
        `LocationId eq ${slot.locationId}`,
        `ScheduleId eq ${slot.scheduleId}`,
        `OccurrenceDate ge datetime'${slot.date}T00:00:00'`,
        `OccurrenceDate lt datetime'${addIsoDays(slot.date, 1)}T00:00:00'`,
      ].join(' and '),
      select: 'Id,GroupId,LocationId,ScheduleId,OccurrenceDate',
    },
    true,
  );
  // Re-checked in memory so a malformed reply can never put another cell's rows in this one.
  const occurrenceIds = rows
    .filter(
      (r) =>
        Number(r.GroupId) === groupId &&
        Number(r.LocationId) === slot.locationId &&
        Number(r.ScheduleId) === slot.scheduleId &&
        isoDatePart(r.OccurrenceDate) === slot.date,
    )
    .map((r) => Number(r.Id))
    .sort((a, b) => a - b);
  const attendances = (await readByIds('/Attendances', occurrenceIds, ATTENDANCE_SELECT, { property: 'OccurrenceId', noCache: true }))
    .filter((a) => occurrenceIds.includes(Number(a.OccurrenceId)))
    .map(toLite);
  return { occurrenceIds, attendances };
}

/** One attendance, uncached, or null when Rock has no such row. */
export async function readAttendance(attendanceId: number): Promise<AttendanceLite | null> {
  const rows = ((await rockRead('/Attendances', { $filter: `Id eq ${attendanceId}`, $select: ATTENDANCE_SELECT, $top: 1 }, true)) || []) as any[];
  const row = rows[0];
  return row && Number(row.Id) === attendanceId ? toLite(row) : null;
}

/** Every PersonAlias of a person. A merge moves aliases between people, so they are read fresh. */
export async function readAliasIds(personId: number): Promise<number[]> {
  const rows = await readByIds('/PersonAlias', [personId], 'Id,PersonId', { property: 'PersonId', noCache: true });
  return rows.filter((r) => Number(r.PersonId) === personId).map((r) => Number(r.Id)).filter((id) => id > 0);
}

/** The person an alias belongs to, or null. */
export async function readAliasPerson(aliasId: number): Promise<number | null> {
  const rows = await readByIds('/PersonAlias', [aliasId], 'Id,PersonId', { noCache: true });
  const row = rows.find((r) => Number(r.Id) === aliasId);
  const personId = Number(row?.PersonId);
  return Number.isInteger(personId) && personId > 0 ? personId : null;
}

const ROCK_RECORD_STATUS_ACTIVE = 3;

/** An active, living person, by id. Name only: no contact data is selected. */
export async function readActivePerson(personId: number): Promise<{ personId: number; name: string } | null> {
  const rows = await readByIds('/People', [personId], 'Id,NickName,FirstName,LastName', {
    extraFilter: `(RecordStatusValueId eq ${ROCK_RECORD_STATUS_ACTIVE} or RecordStatusValueId eq null) and IsDeceased eq false`,
    noCache: true,
  });
  const row = rows.find((r) => Number(r.Id) === personId);
  return row ? { personId, name: [row.NickName || row.FirstName, row.LastName].filter(Boolean).join(' ') } : null;
}

export interface LoadedAssignment extends AttendanceLite {
  groupId: number;
  locationId: number;
  scheduleId: number;
  date: string;
  personId: number | null;
}

/**
 * One attendance with the occurrence it belongs to, when that occurrence is a
 * Group Scheduler slot of `groupId`. An attendance that is missing, on another
 * team, or on an occurrence with no schedule or date is null: they look alike.
 */
export async function loadAssignment(groupId: number, attendanceId: number): Promise<LoadedAssignment | null> {
  const attendance = await readAttendance(attendanceId);
  if (!attendance) return null;
  const [occurrence] = (await readByIds('/AttendanceOccurrences', [attendance.occurrenceId], 'Id,GroupId,LocationId,ScheduleId,OccurrenceDate', { noCache: true })).filter(
    (o) => Number(o.Id) === attendance.occurrenceId,
  );
  const date = isoDatePart(occurrence?.OccurrenceDate);
  if (!occurrence || Number(occurrence.GroupId) !== groupId || occurrence.ScheduleId == null || occurrence.LocationId == null || !date) return null;
  return {
    ...attendance,
    groupId,
    locationId: Number(occurrence.LocationId),
    scheduleId: Number(occurrence.ScheduleId),
    date,
    personId: await readAliasPerson(attendance.aliasId),
  };
}
