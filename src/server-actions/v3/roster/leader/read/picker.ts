import 'server-only';

import {
  blackoutOn,
  campusFromRockId,
  cellStatus,
  compareConflicts,
  nameMatches,
  personName,
  servicesClash,
  type ExclusionRow,
} from '@/lib/v3/roster/leader/leaderRules';
import { ROCK_CAMPUS_CODES } from '@/lib/rosterAccess';
import { ALL_CAMPUSES, type RunsheetCampusCode } from '@/lib/runsheetCampus';
import type {
  LeaderTeam,
  LookupNotice,
  PickerCandidate,
  PickerConflict,
  PickerResult,
  PickerSource,
} from '@/lib/v3/roster/leader/leaderTypes';
import { initialsOf } from '@/lib/v3/roster/viewer/viewerRules';
import { scheduleClock, scheduleFromRow, scheduleRunsOn, type ScheduleRecord } from '@/lib/v3/roster/leader/scheduleDates';
import { addIsoDays, campusTimeZone, isoDatePart } from '@/lib/v3/roster/rosterModel';
import { readAll, readByIds, readSoft, rockRead } from '@/server-actions/v3/roster/leader/read/leaderRockReads';
import { loadTeamStructure } from '@/server-actions/v3/roster/leader/read/teamStructure';
import { resolveGroupCampuses } from '@/server-actions/v3/roster/leader/scope/groupCampus';
import { photoIdsFrom } from '@/server-actions/v3/roster/viewer/viewerPhoto';

/** The most team members and guests one search lists. A longer match list asks the leader to narrow the search. */
export const MEMBER_LIMIT = 60;
export const GUEST_LIMIT = 15;
/** A guest search needs this many characters, so it never lists the whole of Rock. */
export const GUEST_MIN_QUERY = 2;
const GUEST_MAX_WORDS = 3;

const ROCK_RECORD_STATUS_ACTIVE = 3;
/** Name and campus only. No email, phone or address is ever selected. */
const PERSON_SELECT = 'Id,NickName,FirstName,LastName,PrimaryCampusId';
/** Team members only: whether they have a profile photo. A guest is never asked about. */
const MEMBER_SELECT = `${PERSON_SELECT},PhotoId`;
const ACTIVE_PERSON = `(RecordStatusValueId eq ${ROCK_RECORD_STATUS_ACTIVE} or RecordStatusValueId eq null) and IsDeceased eq false`;

interface Person {
  personId: number;
  name: string;
  /** Everything a search may match: nickname, legal first name and last name. */
  searchText: string;
  campus: PickerCandidate['campus'];
  source: PickerSource;
  initials: string;
  /** Always false for a guest: a search never says who has a photo. */
  hasPhoto: boolean;
}

const escapeOData = (value: string) => value.replace(/'/g, "''");

function toPerson(row: any, source: PickerSource): Person | null {
  const personId = Number(row?.Id);
  const name = personName(row);
  if (!Number.isInteger(personId) || personId <= 0 || !name) return null;
  const searchText = [row.NickName, row.FirstName, row.LastName].filter(Boolean).join(' ');
  const hasPhoto = source === 'team-member' && Number(row.PhotoId) > 0;
  return { personId, name, searchText, campus: campusFromRockId(row.PrimaryCampusId), source, initials: initialsOf(row), hasPhoto };
}

/** The team's active memberships, and the Rock rows of the people in them who are active and alive. */
async function readActiveMembers(team: LeaderTeam): Promise<{ members: any[]; rows: any[] }> {
  const members = await readAll('/GroupMembers', { filter: `GroupId eq ${team.groupId} and GroupMemberStatus eq '1' and IsArchived eq false`, select: 'Id,PersonId,GroupRoleId' }, true);
  const rows = await readByIds('/People', members.map((m) => Number(m.PersonId)), MEMBER_SELECT, { extraFilter: ACTIVE_PERSON });
  return { members, rows };
}

/** The photo id of each of the team's listable members who has one, for the picker's photo route. */
export async function readMemberPhotoIds(team: LeaderTeam): Promise<Map<number, number>> {
  const { members, rows } = await readActiveMembers(team);
  return photoIdsFrom(rows, new Set(members.map((m) => Number(m.PersonId))));
}

async function readTeamMembers(
  team: LeaderTeam,
  query: string,
): Promise<{ people: Person[]; matchedIds: Set<number>; roleIds: Map<number, Set<number>>; truncated: boolean }> {
  const { members, rows } = await readActiveMembers(team);
  const roleIds = new Map<number, Set<number>>();
  for (const m of members) roleIds.set(Number(m.PersonId), (roleIds.get(Number(m.PersonId)) ?? new Set()).add(Number(m.GroupRoleId)));
  const people = rows
    .map((row) => toPerson(row, 'team-member'))
    .filter((p): p is Person => p !== null && nameMatches(p.searchText, query))
    .sort((a, b) => a.name.localeCompare(b.name) || a.personId - b.personId);
  // Every matching member is kept out of the guest search, including those past the list limit.
  return { people: people.slice(0, MEMBER_LIMIT), matchedIds: new Set(people.map((m) => m.personId)), roleIds, truncated: people.length > MEMBER_LIMIT };
}

/**
 * The names of each listed member's roles in this team, each once, in Rock's role
 * order and then by name. The lookup only decorates the list, so it fails soft.
 */
async function readRoleNames(
  members: Person[],
  roleIds: ReadonlyMap<number, ReadonlySet<number>>,
  notices: LookupNotice[],
): Promise<Map<number, string[]>> {
  const ids = members.flatMap((m) => [...(roleIds.get(m.personId) ?? [])]);
  // Its own memory key: a refused name lookup must not push the team-lead check onto its fallback role ids.
  const rows = await readSoft('/GroupTypeRoles', notices, () => readByIds('/GroupTypeRoles', ids, 'Id,Name,Order'), [] as any[], 'picker-role-names');
  const roles = rows
    .map((row) => ({ id: Number(row.Id), name: String(row.Name || '').trim(), order: Number(row.Order) || 0 }))
    .filter((role) => role.name)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  return new Map(
    members.map((m) => [m.personId, [...new Set(roles.filter((r) => roleIds.get(m.personId)?.has(r.id)).map((r) => r.name))]]),
  );
}

/** Whose people a guest search may find (issue 491): everyone for a Global editor, otherwise these campuses. */
export type GuestCampuses = typeof ALL_CAMPUSES | readonly RunsheetCampusCode[];

async function readGuests(
  query: string,
  exclude: ReadonlySet<number>,
  campuses: GuestCampuses,
): Promise<{ people: Person[]; truncated: boolean }> {
  const words = query.split(' ').filter(Boolean).slice(0, GUEST_MAX_WORDS);
  if (query.length < GUEST_MIN_QUERY || words.length === 0) return { people: [], truncated: false };
  const everyCampus = campuses === ALL_CAMPUSES;
  const campusIds = Object.keys(ROCK_CAMPUS_CODES).map(Number).filter((id) => !everyCampus && campuses.includes(ROCK_CAMPUS_CODES[id]));
  // No campus means no guests, never everyone.
  if (!everyCampus && campusIds.length === 0) return { people: [], truncated: false };
  const inCampus = everyCampus ? '' : ` and (${campusIds.map((id) => `PrimaryCampusId eq ${id}`).join(' or ')})`;
  const matchesWord = (word: string) => {
    const w = escapeOData(word);
    return `(substringof('${w}', FirstName) or substringof('${w}', NickName) or substringof('${w}', LastName))`;
  };
  const rows = (await rockRead(
    '/People',
    {
      $filter: `${ACTIVE_PERSON}${inCampus} and ${words.map(matchesWord).join(' and ')}`,
      $select: PERSON_SELECT,
      $orderby: 'LastName asc',
      $top: GUEST_LIMIT + exclude.size + 1,
    },
    true,
  )) as any[] | null;
  const people = (rows || [])
    // Checked again here, so a malformed reply can never show someone of another campus.
    .filter((row) => everyCampus || campusIds.includes(Number(row?.PrimaryCampusId)))
    .map((row) => toPerson(row, 'guest'))
    .filter((p): p is Person => p !== null && !exclude.has(p.personId) && nameMatches(p.searchText, query));
  return { people: people.slice(0, GUEST_LIMIT), truncated: people.length > GUEST_LIMIT };
}

interface PersonAssignment {
  attendanceId: number;
  personId: number;
  groupId: number;
  locationId: number;
  scheduleId: number;
  status: 'needs-response' | 'confirmed';
}

/**
 * Each person's live (not declined, not removed) assignments on one date, read
 * through their aliases. The window is padded a day each side because Rock
 * overwrites an attendance's StartDateTime with the check-in time, so the
 * occurrence date decides.
 */
async function readAssignmentsOn(date: string, aliasToPerson: ReadonlyMap<number, number>): Promise<PersonAssignment[]> {
  if (aliasToPerson.size === 0) return [];
  const rows = await readByIds('/Attendances', [...aliasToPerson.keys()], 'Id,OccurrenceId,PersonAliasId,RSVP,RequestedToAttend,ScheduledToAttend', {
    property: 'PersonAliasId',
    extraFilter: `StartDateTime ge datetime'${addIsoDays(date, -1)}T00:00:00' and StartDateTime lt datetime'${addIsoDays(date, 2)}T00:00:00'`,
    noCache: true,
  });
  const live = rows
    .filter((r) => aliasToPerson.has(Number(r.PersonAliasId)))
    .map((row) => ({ row, status: cellStatus(row) }))
    .filter((r): r is { row: any; status: 'needs-response' | 'confirmed' } => r.status !== null && r.status !== 'declined');
  const occurrences = await readByIds('/AttendanceOccurrences', live.map((r) => Number(r.row.OccurrenceId)), 'Id,GroupId,LocationId,ScheduleId,OccurrenceDate', { noCache: true });
  const occurrenceById = new Map<number, any>(occurrences.map((o) => [Number(o.Id), o]));
  const out: PersonAssignment[] = [];
  for (const { row, status } of live) {
    const occurrence = occurrenceById.get(Number(row.OccurrenceId));
    if (!occurrence || occurrence.ScheduleId == null || isoDatePart(occurrence.OccurrenceDate) !== date) continue;
    out.push({
      attendanceId: Number(row.Id),
      personId: aliasToPerson.get(Number(row.PersonAliasId)) as number,
      groupId: Number(occurrence.GroupId),
      locationId: Number(occurrence.LocationId),
      scheduleId: Number(occurrence.ScheduleId),
      status,
    });
  }
  return out;
}

/**
 * Candidates for one position at one service: the team's members first, then
 * (from `GUEST_MIN_QUERY` characters) guests from `guestCampuses`. Each is
 * checked against Rock's scheduler blackouts (unassignable, with the reason)
 * and against their other assignments that overlap the service (a conflict
 * entry, a warning rather than a block). Only the name and campus of anyone is
 * read, plus a member's role in this team. A refused read, blackouts included,
 * is a refusal and never an empty answer; role names are the exception and are
 * left out instead.
 */
export async function loadPicker(
  team: LeaderTeam,
  target: { locationId: number; scheduleId: number; date: string },
  query: string,
  guestCampuses: GuestCampuses,
  notices: LookupNotice[],
): Promise<PickerResult | null> {
  const structure = await loadTeamStructure(team, notices);
  const position = structure.positions.find((p) => p.locationId === target.locationId);
  const schedule: ScheduleRecord | undefined = structure.schedules.get(target.scheduleId);
  // Only a service the team really runs, in a position wired to it, can be filled.
  if (!position || !schedule || !position.scheduleIds.includes(schedule.id) || !scheduleRunsOn(schedule, target.date)) return null;
  const clock = scheduleClock(schedule);
  const occurrence = { scheduleId: schedule.id, service: schedule.name, date: target.date, ...clock, timeZone: team.timeZone };

  const members = await readTeamMembers(team, query);
  const guests = await readGuests(query, members.matchedIds, guestCampuses);
  const people = [...members.people, ...guests.people];

  const aliasRows = await readByIds('/PersonAlias', people.map((p) => p.personId), 'Id,PersonId', { property: 'PersonId', noCache: true });
  const personIds = new Set(people.map((p) => p.personId));
  // Re-checked in memory so a malformed reply can never attach someone else's rows.
  const aliasToPerson = new Map<number, number>(
    aliasRows.filter((a) => personIds.has(Number(a.PersonId))).map((a) => [Number(a.Id), Number(a.PersonId)]),
  );

  const [roleNames, exclusions, assignments] = await Promise.all([
    readRoleNames(members.people, members.roleIds, notices),
    readByIds('/PersonScheduleExclusions', [...aliasToPerson.keys()], 'Id,PersonAliasId,StartDate,EndDate,Title,GroupId', {
      property: 'PersonAliasId',
      extraFilter: `StartDate le datetime'${target.date}T00:00:00'`,
      noCache: true,
    }) as Promise<ExclusionRow[]>,
    readAssignmentsOn(target.date, aliasToPerson),
  ]);

  const conflictsByPerson = await conflictsFor(team, occurrence, position.locationId, assignments, notices);
  const aliasesByPerson = new Map<number, Set<number>>();
  for (const [aliasId, personId] of aliasToPerson) aliasesByPerson.set(personId, (aliasesByPerson.get(personId) ?? new Set()).add(aliasId));

  const candidates: PickerCandidate[] = people.map((person) => {
    const blackout = blackoutOn(exclusions, aliasesByPerson.get(person.personId) ?? new Set(), target.date, team.groupId);
    const mine = conflictsByPerson.get(person.personId);
    const alreadyAssigned = Boolean(mine?.inThisPosition);
    return {
      personId: person.personId,
      name: person.name,
      campus: person.campus,
      source: person.source,
      initials: person.initials,
      hasPhoto: person.hasPhoto,
      roles: roleNames.get(person.personId) ?? [],
      blackout,
      unassignable: blackout !== null || alreadyAssigned,
      unassignableReason: blackout ? 'blackout' : alreadyAssigned ? 'already-assigned' : null,
      conflicts: mine?.conflicts ?? [],
    };
  });

  return {
    team,
    position: { locationId: position.locationId, name: position.name },
    occurrence,
    query,
    candidates,
    truncated: members.truncated || guests.truncated,
    degraded: notices,
  };
}

/**
 * The assignments that overlap the service, per person. The person's own
 * assignment in this position at this service is reported separately, as
 * "already assigned", and is not a conflict.
 */
async function conflictsFor(
  team: LeaderTeam,
  target: { scheduleId: number; date: string; startTime: string | null; endTime: string | null; timeZone: string },
  locationId: number,
  assignments: PersonAssignment[],
  notices: LookupNotice[],
): Promise<Map<number, { conflicts: PickerConflict[]; inThisPosition: boolean }>> {
  const out = new Map<number, { conflicts: PickerConflict[]; inThisPosition: boolean }>();
  if (assignments.length === 0) return out;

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

  for (const row of assignments) {
    const schedule = scheduleById.get(row.scheduleId);
    // A service that no longer runs on that date (switched off, or the date excluded) holds nobody.
    if (!schedule || !scheduleRunsOn(schedule, target.date)) continue;
    const entry = out.get(row.personId) ?? { conflicts: [], inThisPosition: false };
    out.set(row.personId, entry);

    const sameTeam = row.groupId === team.groupId;
    if (sameTeam && row.locationId === locationId && row.scheduleId === target.scheduleId) {
      entry.inThisPosition = true;
      continue;
    }
    const group = groupById.get(row.groupId);
    const campus = campusByGroup.get(row.groupId) ?? null;
    const clock = scheduleClock(schedule);
    const { clash, sameService } = servicesClash(
      { scheduleId: target.scheduleId, date: target.date, startTime: target.startTime, endTime: target.endTime, timeZone: target.timeZone },
      { scheduleId: row.scheduleId, date: target.date, ...clock, timeZone: campusTimeZone(campus) },
    );
    if (!clash) continue;
    entry.conflicts.push({
      attendanceId: row.attendanceId,
      sameService,
      sameTeam,
      team: String(group?.Name || '').trim(),
      role: locationName.get(row.locationId) ?? '',
      service: schedule.name,
      campus,
      date: target.date,
      ...clock,
      status: row.status,
    });
  }
  for (const entry of out.values()) entry.conflicts.sort(compareConflicts);
  return out;
}
