import 'server-only';

import { buildCell, personName, UNKNOWN_PERSON, cellStatus } from '@/lib/v3/roster/leader/leaderRules';
import { initialsOf, NO_INITIALS } from '@/lib/v3/roster/viewer/viewerRules';
import type {
  GridCell,
  GridOccupant,
  GridOccurrence,
  LeaderTeam,
  LookupNotice,
  TeamGrid,
} from '@/lib/v3/roster/leader/leaderTypes';
import { hasUnsupportedRecurrence, scheduleClock, scheduleRunDates } from '@/lib/v3/roster/leader/scheduleDates';
import { addIsoDays, isoDatePart } from '@/lib/v3/roster/rosterModel';
import { readAll, readByIds } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { loadTeamStructure, type TeamStructure } from '@/server-actions/v3/roster/leader/read/teamStructure';

export const occurrenceKey = (scheduleId: number, date: string) => `${scheduleId}:${date}`;

/**
 * The services the team runs in `[from, to]`, from each schedule's own
 * calendar: active schedules only, without the dates Rock excludes. Ordered by
 * date, start time, then schedule id, so simultaneous services keep a stable order.
 */
export function plannedOccurrences(
  team: LeaderTeam,
  structure: TeamStructure,
  from: string,
  to: string,
): Omit<GridOccurrence, 'cells' | 'gapCount'>[] {
  const scheduleIds = new Set(structure.positions.flatMap((p) => p.scheduleIds));
  const out: Omit<GridOccurrence, 'cells' | 'gapCount'>[] = [];
  for (const scheduleId of scheduleIds) {
    const schedule = structure.schedules.get(scheduleId);
    if (!schedule) continue;
    const { startTime, endTime } = scheduleClock(schedule);
    for (const date of scheduleRunDates(schedule, from, to)) {
      out.push({ key: occurrenceKey(scheduleId, date), scheduleId, service: schedule.name, date, startTime, endTime, timeZone: team.timeZone });
    }
  }
  return out.sort(
    (a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99') || a.scheduleId - b.scheduleId,
  );
}

const ATTENDANCE_SELECT = 'Id,OccurrenceId,PersonAliasId,RSVP,RequestedToAttend,ScheduledToAttend,DeclineReasonValueId';

interface GridPerson {
  personId: number;
  name: string;
  initials: string;
  hasPhoto: boolean;
}

/**
 * Everyone's name, by PersonAlias id. A name Rock cannot give is left out of
 * the map. `withPhotos` also reads whether each person has a profile photo (a
 * flag only, never the photo or its address) for the read-only team view.
 */
async function readPeopleByAlias(aliasIds: number[], withPhotos: boolean): Promise<Map<number, GridPerson>> {
  const aliases = await readByIds('/PersonAlias', aliasIds, 'Id,PersonId', { noCache: true });
  const people = await readByIds(
    '/People',
    aliases.map((a) => Number(a.PersonId)),
    withPhotos ? 'Id,NickName,FirstName,LastName,PhotoId' : 'Id,NickName,FirstName,LastName',
  );
  const byPerson = new Map<number, GridPerson>(
    people.map((p) => [
      Number(p.Id),
      { personId: Number(p.Id), name: personName(p), initials: initialsOf(p), hasPhoto: Number(p.PhotoId) > 0 },
    ]),
  );
  return new Map(
    aliases
      .filter((a) => Number(a.Id) > 0 && Number(a.PersonId) > 0)
      .map((a) => {
        const person = byPerson.get(Number(a.PersonId));
        return [Number(a.Id), { personId: Number(a.PersonId), name: person?.name ?? '', initials: person?.initials ?? NO_INITIALS, hasPhoto: person?.hasPhoto ?? false }];
      }),
  );
}

export interface GridOptions {
  /** Add `initials` and `hasPhoto` to every occupant. The read-only team view sets it. A leader's read never does. */
  photos?: boolean;
}

/**
 * The team roster for a date range: its positions, its services, and who is in
 * each position at each service. A person appears in a cell with the state
 * Rock holds for them (pending, accepted or declined). Rows the scheduler
 * removed are not assignments. Only the team's own occurrences on dates it runs
 * are read, so an assignment left on an excluded date or a switched-off
 * schedule never shows. Without `options.photos` the result is exactly what a
 * leader has always received.
 */
export async function loadTeamGrid(
  team: LeaderTeam,
  from: string,
  to: string,
  notices: LookupNotice[],
  options: GridOptions = {},
): Promise<TeamGrid> {
  const structure = await loadTeamStructure(team, notices);
  const planned = plannedOccurrences(team, structure, from, to);
  const wired = new Set(structure.positions.flatMap((p) => p.scheduleIds));
  const unsupportedSchedules = [...wired]
    .map((id) => structure.schedules.get(id))
    .filter((s): s is NonNullable<typeof s> => s !== undefined && s.isActive && hasUnsupportedRecurrence(s.iCalendarContent))
    .map((s) => ({ scheduleId: s.id, service: s.name }));
  const base = { team, from, to, positions: structure.positions, unsupportedSchedules, degraded: notices };
  if (planned.length === 0) return { ...base, occurrences: [] };

  const occurrenceRows = await readAll(
    '/AttendanceOccurrences',
    {
      filter: [
        `GroupId eq ${team.groupId}`,
        `OccurrenceDate ge datetime'${from}T00:00:00'`,
        `OccurrenceDate lt datetime'${addIsoDays(to, 1)}T00:00:00'`,
      ].join(' and '),
      select: 'Id,GroupId,LocationId,ScheduleId,OccurrenceDate',
    },
    true,
  );

  // Rock can hold more than one occurrence row for the same slot: they share a cell.
  const slotByOccurrenceId = new Map<number, { key: string; locationId: number }>();
  for (const row of occurrenceRows) {
    const date = isoDatePart(row.OccurrenceDate);
    if (!date || Number(row.GroupId) !== team.groupId || row.ScheduleId == null) continue;
    slotByOccurrenceId.set(Number(row.Id), { key: occurrenceKey(Number(row.ScheduleId), date), locationId: Number(row.LocationId) });
  }

  const attendances = await readByIds('/Attendances', [...slotByOccurrenceId.keys()], ATTENDANCE_SELECT, {
    property: 'OccurrenceId',
    noCache: true,
  });
  const live = attendances.filter((a) => slotByOccurrenceId.has(Number(a.OccurrenceId)) && cellStatus(a) !== null);
  const withPhotos = options.photos === true;
  const people = await readPeopleByAlias(live.map((a) => Number(a.PersonAliasId)), withPhotos);

  const occupantsBySlot = new Map<string, GridOccupant[]>();
  for (const row of live) {
    const slot = slotByOccurrenceId.get(Number(row.OccurrenceId)) as { key: string; locationId: number };
    const person = people.get(Number(row.PersonAliasId));
    const status = cellStatus(row) as GridOccupant['status'];
    const slotKey = `${slot.key}#${slot.locationId}`;
    const list = occupantsBySlot.get(slotKey) ?? [];
    list.push({
      attendanceId: Number(row.Id),
      personId: person?.personId ?? null,
      name: person?.name || UNKNOWN_PERSON,
      status,
      declineReasonId: status === 'declined' && row.DeclineReasonValueId != null ? Number(row.DeclineReasonValueId) : null,
      ...(withPhotos ? { initials: person?.initials ?? NO_INITIALS, hasPhoto: person?.hasPhoto ?? false } : {}),
    });
    occupantsBySlot.set(slotKey, list);
  }

  const occurrences: GridOccurrence[] = planned.map((occurrence) => {
    const cells: GridCell[] = structure.positions
      .filter((p) => p.scheduleIds.includes(occurrence.scheduleId))
      .map((p) => buildCell(p.locationId, occupantsBySlot.get(`${occurrence.key}#${p.locationId}`) ?? []));
    return { ...occurrence, cells, gapCount: cells.filter((c) => c.gap).length };
  });
  return { ...base, occurrences };
}
