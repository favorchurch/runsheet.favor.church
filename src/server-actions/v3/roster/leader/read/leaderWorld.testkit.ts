/**
 * One small Rock world for the leader roster tests (MNL and BNE, made-up
 * people). Dates: 2026-12-06, -13, -20 and -27 are Sundays.
 *
 * Teams (GroupType 23 unless noted)
 *   5001 MNL Audio       the signed-in leader (ME) leads it: positions 1001 and 1002
 *   5002 BNE Audio       ME leads it as a Unit Head: position 1003, BNE 9AM
 *   5003 MNL Lights      ME is only a member, so it is not theirs to lead
 *   5004 Un-campused     leads it; no Rock campus, so MNL comes from its parent root 57
 *   5005 (GroupType 28)  a leader role, but not a serving team
 *   5006 MNL Old Team    inactive
 *
 * Schedules
 *   557 MNL Crowne 11:30AM   active, Dec 13 excluded
 *   558 MNL Crowne 5:30PM    switched off
 *   559 MNL Crowne 3PM       active, Dec 20 excluded
 *   560 MNL Overflow 11:30AM active, same clock as 557
 *   600 BNE Sunday 9AM       active
 */
import type { FakeDb } from '@/server-actions/v3/roster/leader/read/leaderRockFake.testkit';

export const ME = 100;
export const ANA = 101;
export const BEN = 102;
export const CARA = 103;
export const DEV = 104;
export const GUS = 201;

const ical = (start: string, end: string, extra = '', day = '20260816') =>
  `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTEND:${day}T${end}\r\nDTSTART:${day}T${start}\r\n${extra}RRULE:FREQ=WEEKLY;UNTIL=20270329T000000;BYDAY=SU\r\nEND:VEVENT\r\nEND:VCALENDAR`;

export const aliasOf = (personId: number) => personId * 10;

let nextId = 1;
const id = () => nextId++;

/** An attendance on an occurrence. `state` mirrors Rock's flags and RSVP. */
export function attendance(
  occurrenceId: number,
  personId: number,
  state: 'pending' | 'confirmed' | 'declined' | 'removed',
  extra: Record<string, unknown> = {},
) {
  const flags = {
    pending: { RSVP: 3, RequestedToAttend: true, ScheduledToAttend: false },
    confirmed: { RSVP: 1, RequestedToAttend: true, ScheduledToAttend: true },
    declined: { RSVP: 0, RequestedToAttend: true, ScheduledToAttend: false },
    removed: { RSVP: 3, RequestedToAttend: false, ScheduledToAttend: false },
  }[state];
  const occurrence = leaderWorldOccurrenceDates.get(occurrenceId) ?? '2026-12-06';
  return { Id: id(), OccurrenceId: occurrenceId, PersonAliasId: aliasOf(personId), ...flags, StartDateTime: `${occurrence}T00:00:00`, ...extra };
}

/** Occurrence id -> its date, so attendances carry a matching StartDateTime. */
export const leaderWorldOccurrenceDates = new Map<number, string>();

function occurrence(Id: number, GroupId: number, LocationId: number, ScheduleId: number, date: string) {
  leaderWorldOccurrenceDates.set(Id, date);
  return { Id, GroupId, LocationId, ScheduleId, OccurrenceDate: `${date}T00:00:00` };
}

export function leaderWorld(): FakeDb {
  nextId = 1;
  leaderWorldOccurrenceDates.clear();
  const person = (Id: number, NickName: string, LastName: string, extra: Record<string, unknown> = {}) => ({
    Id,
    NickName,
    FirstName: NickName,
    LastName,
    PrimaryCampusId: 1,
    RecordStatusValueId: 3,
    IsDeceased: false,
    // Contact data a read must never select.
    Email: `${NickName.toLowerCase()}@example.test`,
    PhoneNumbers: [{ Number: '5550100' }],
    ...extra,
  });
  const member = (GroupId: number, PersonId: number, GroupRoleId: number, extra: Record<string, unknown> = {}) => ({
    Id: id(),
    GroupId,
    PersonId,
    GroupRoleId,
    GroupTypeId: 23,
    GroupMemberStatus: 1,
    IsArchived: false,
    ...extra,
  });

  const AttendanceOccurrences = [
    occurrence(9001, 5001, 1001, 557, '2026-12-06'),
    occurrence(9002, 5001, 1002, 557, '2026-12-06'),
    // Left on a date Rock now excludes, and on a schedule that is switched off.
    occurrence(9003, 5001, 1001, 557, '2026-12-13'),
    occurrence(9004, 5001, 1001, 559, '2026-12-13'),
    occurrence(9005, 5001, 1001, 559, '2026-12-20'),
    occurrence(9006, 5001, 1001, 558, '2026-12-06'),
    occurrence(9007, 5001, 1002, 560, '2026-12-06'),
    occurrence(9008, 5003, 1005, 557, '2026-12-06'),
    occurrence(9009, 5002, 1003, 600, '2026-12-06'),
  ];

  const Attendances = [
    // 5001 Dec 6 11:30, Audio Lead: accepted, pending (after an older decline), declined.
    attendance(9001, ANA, 'confirmed'),
    attendance(9001, BEN, 'declined'),
    attendance(9001, BEN, 'pending'),
    attendance(9001, CARA, 'declined'),
    // FOH Engineer: only a decline and a removed row, so the cell is a gap.
    attendance(9002, BEN, 'declined'),
    attendance(9002, CARA, 'removed'),
    // Persisted on the excluded Dec 13 11:30 date and on the switched-off 5:30PM.
    attendance(9003, ANA, 'confirmed'),
    attendance(9004, ANA, 'pending'),
    attendance(9005, ANA, 'confirmed'),
    attendance(9006, BEN, 'confirmed'),
    attendance(9007, DEV, 'confirmed'),
    // Ana is also on MNL Lights at the same service.
    attendance(9008, ANA, 'confirmed'),
    attendance(9009, GUS, 'pending'),
  ];

  return {
    GroupTypeRoles: [
      // Order disagrees with Id and name order, so only Rock's own role order sorts them right.
      { Id: 20, Name: 'Overall Head', GroupTypeId: 23, IsLeader: true, Order: 0 },
      { Id: 55, Name: 'Unit Head', GroupTypeId: 23, IsLeader: true, Order: 1 },
      { Id: 75, Name: 'Team Leader', GroupTypeId: 23, IsLeader: true, Order: 2 },
      { Id: 69, Name: 'Captain', GroupTypeId: 23, IsLeader: true, Order: 3 },
      { Id: 30, Name: 'Member', GroupTypeId: 23, IsLeader: false, Order: 4 },
    ],
    Groups: [
      { Id: 57, Name: 'MNL Ministry Teams', GroupTypeId: 23, CampusId: null, ParentGroupId: null, IsActive: true },
      { Id: 5001, Name: 'MNL Audio', GroupTypeId: 23, CampusId: 1, ParentGroupId: 57, IsActive: true },
      { Id: 5002, Name: 'BNE Audio', GroupTypeId: 23, CampusId: 2, ParentGroupId: 59, IsActive: true },
      { Id: 5003, Name: 'MNL Lights', GroupTypeId: 23, CampusId: 1, ParentGroupId: 57, IsActive: true },
      { Id: 5004, Name: 'Uncampused Team', GroupTypeId: 23, CampusId: null, ParentGroupId: 57, IsActive: true },
      { Id: 5005, Name: 'MNL Staff Unit', GroupTypeId: 28, CampusId: 1, ParentGroupId: null, IsActive: true },
      { Id: 5006, Name: 'MNL Old Team', GroupTypeId: 23, CampusId: 1, ParentGroupId: 57, IsActive: false },
    ],
    GroupMembers: [
      member(5001, ME, 20),
      member(5002, ME, 55),
      member(5003, ME, 30),
      member(5004, ME, 75),
      member(5005, ME, 20, { GroupTypeId: 28 }),
      member(5006, ME, 20),
      member(5001, ANA, 30),
      member(5001, BEN, 30),
      member(5001, CARA, 30),
      member(5001, DEV, 30, { IsArchived: true }),
      member(5002, GUS, 30),
    ],
    People: [
      person(ME, 'Rico', 'Leader'),
      person(ANA, 'Ana', 'Reyes'),
      person(BEN, 'Ben', 'Cruz'),
      person(CARA, 'Cara', 'Diaz'),
      person(DEV, 'Dev', 'Eze'),
      person(GUS, 'Gus', 'Guest', { PrimaryCampusId: 2 }),
      person(202, 'Gina', 'Guest', { RecordStatusValueId: 5 }),
      person(203, 'Gil', 'Guest', { IsDeceased: true }),
      person(205, 'Greta', 'Reyes', { PrimaryCampusId: 3 }),
      person(206, 'Bobby', 'Lim', { FirstName: 'Robert' }),
      person(300, 'Ned', 'Editor'),
    ],
    PersonAlias: [ME, ANA, BEN, CARA, DEV, GUS, 202, 203, 205, 206, 300].map((p) => ({ Id: aliasOf(p), PersonId: p })),
    Locations: [
      { Id: 1001, Name: 'Audio Lead' },
      { Id: 1002, Name: 'FOH Engineer' },
      { Id: 1003, Name: 'Monitor Tech' },
      { Id: 1004, Name: 'Stage Hand' },
      { Id: 1005, Name: 'Lighting Op' },
    ],
    GroupLocations: [
      { Id: 1, GroupId: 5001, LocationId: 1001, Schedules: [{ Id: 557, Name: 'MNL Crowne 11:30AM' }, { Id: 558, Name: 'MNL Crowne 5:30PM' }, { Id: 559, Name: 'MNL Crowne 3PM' }] },
      { Id: 2, GroupId: 5001, LocationId: 1002, Schedules: [{ Id: 557, Name: 'MNL Crowne 11:30AM' }, { Id: 559, Name: 'MNL Crowne 3PM' }, { Id: 560, Name: 'MNL Overflow 11:30AM' }] },
      { Id: 3, GroupId: 5002, LocationId: 1003, Schedules: [{ Id: 600, Name: 'BNE Sunday 9AM' }] },
      { Id: 4, GroupId: 5003, LocationId: 1005, Schedules: [{ Id: 557, Name: 'MNL Crowne 11:30AM' }] },
      { Id: 5, GroupId: 5004, LocationId: 1004, Schedules: [{ Id: 557, Name: 'MNL Crowne 11:30AM' }] },
    ],
    Schedules: [
      { Id: 557, Name: 'MNL Crowne 11:30AM', IsActive: true, iCalendarContent: ical('113000', '133000', 'EXDATE:20261213/P1D\r\n'), WeeklyTimeOfDay: null, EffectiveStartDate: '2026-08-16T00:00:00+08:00', EffectiveEndDate: '2027-03-28T00:00:00+08:00' },
      { Id: 558, Name: 'MNL Crowne 5:30PM', IsActive: false, iCalendarContent: ical('173000', '193000'), WeeklyTimeOfDay: null, EffectiveStartDate: null, EffectiveEndDate: null },
      { Id: 559, Name: 'MNL Crowne 3PM', IsActive: true, iCalendarContent: ical('150000', '170000', 'EXDATE:20261220/P1D\r\n'), WeeklyTimeOfDay: null, EffectiveStartDate: null, EffectiveEndDate: null },
      { Id: 560, Name: 'MNL Overflow 11:30AM', IsActive: true, iCalendarContent: ical('113000', '133000'), WeeklyTimeOfDay: null, EffectiveStartDate: null, EffectiveEndDate: null },
      { Id: 600, Name: 'BNE Sunday 9AM', IsActive: true, iCalendarContent: ical('090000', '103000'), WeeklyTimeOfDay: null, EffectiveStartDate: null, EffectiveEndDate: null },
    ],
    AttendanceOccurrences,
    Attendances,
    PersonScheduleExclusions: [
      { Id: 1, PersonAliasId: aliasOf(BEN), StartDate: '2026-12-05T00:00:00', EndDate: '2026-12-07T00:00:00', Title: 'Out of town', GroupId: null },
      // Limited to the BNE team, so it does not touch MNL Audio.
      { Id: 2, PersonAliasId: aliasOf(CARA), StartDate: '2026-12-06T00:00:00', EndDate: '2026-12-06T00:00:00', Title: 'BNE only', GroupId: 5002 },
    ],
  };
}

/** A signed-in session: the identity, with whatever runsheet access the test gives it. */
export function leaderSession(personId = ME, overrides: Record<string, unknown> = {}) {
  return {
    personId,
    personIds: [personId, 999],
    contact: { id: personId, campusId: 1 },
    rolesMap: {},
    access: { campusIds: [1], runsheetCampuses: ['MNL'], runsheetEditCampuses: [] },
    ...overrides,
  } as any;
}
