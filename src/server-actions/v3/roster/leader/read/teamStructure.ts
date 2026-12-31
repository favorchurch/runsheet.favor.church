import 'server-only';

import type { GridPosition, LeaderTeam, LookupNotice } from '@/lib/v3/roster/leader/leaderTypes';
import { scheduleFromRow, type ScheduleRecord } from '@/lib/v3/roster/leader/scheduleDates';
import { readByIds, readSoft, rockRead } from '@/server-actions/v3/roster/leader/read/leaderRockReads';

export interface TeamStructure {
  /** Exactly the team's Rock scheduling locations (its GroupLocations), by name. */
  positions: GridPosition[];
  /** The schedules linked to any position, active or not, by id. */
  schedules: Map<number, ScheduleRecord>;
}

const positionFallbackName = (locationId: number) => `Position ${locationId}`;

/**
 * The team's positions and the schedules each runs, read from Rock's Group
 * Scheduler wiring: GroupLocations with their Schedules. Schedules are read
 * fresh, since whether one is active, and which dates it excludes, decides what
 * a leader may roster. Position names are a lookup that fails soft.
 */
export async function loadTeamStructure(team: LeaderTeam, notices: LookupNotice[]): Promise<TeamStructure> {
  const groupLocations = ((await rockRead(
    '/GroupLocations',
    {
      $filter: `GroupId eq ${team.groupId}`,
      $expand: 'Schedules',
      $select: 'GroupId,LocationId,Schedules/Id,Schedules/Name',
      $top: 500,
    },
    true,
    { mustBeList: true },
  )) || []) as any[];

  const scheduleIdsByLocation = new Map<number, Set<number>>();
  for (const row of groupLocations) {
    if (row.GroupId != null && Number(row.GroupId) !== team.groupId) continue;
    const locationId = Number(row.LocationId ?? row.Location?.Id);
    if (!Number.isInteger(locationId) || locationId <= 0) continue;
    const set = scheduleIdsByLocation.get(locationId) ?? new Set<number>();
    for (const schedule of row.Schedules || []) {
      const id = Number(schedule?.Id);
      if (Number.isInteger(id) && id > 0) set.add(id);
    }
    scheduleIdsByLocation.set(locationId, set);
  }

  const locationIds = [...scheduleIdsByLocation.keys()];
  const scheduleIds = [...new Set([...scheduleIdsByLocation.values()].flatMap((set) => [...set]))];
  const [locationRows, scheduleRows] = await Promise.all([
    readSoft('/Locations', notices, () => readByIds('/Locations', locationIds, 'Id,Name'), [] as any[]),
    readByIds('/Schedules', scheduleIds, 'Id,Name,IsActive,iCalendarContent,WeeklyTimeOfDay,EffectiveStartDate,EffectiveEndDate', {
      noCache: true,
    }),
  ]);

  const nameByLocation = new Map<number, string>(locationRows.map((l) => [Number(l.Id), String(l.Name || '').trim()]));
  const positions: GridPosition[] = locationIds
    .map((locationId) => ({
      locationId,
      name: nameByLocation.get(locationId) || positionFallbackName(locationId),
      scheduleIds: [...(scheduleIdsByLocation.get(locationId) as Set<number>)].sort((a, b) => a - b),
    }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.locationId - b.locationId);

  const schedules = new Map<number, ScheduleRecord>();
  for (const row of scheduleRows) {
    const schedule = scheduleFromRow(row);
    if (schedule) schedules.set(schedule.id, schedule);
  }
  return { positions, schedules };
}
