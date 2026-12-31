/** Made-up people for the role proof, one for each kind of access, and the made-up Rock records about them. */

/** Rock's GroupType 23 roles. */
const MEMBER = 24;
const UNIT_HEAD = 55;
const TEAM_LEADER = 75;

export const ROLE_NAMES = [
  { Id: MEMBER, Name: 'Member', IsLeader: false },
  { Id: UNIT_HEAD, Name: 'Unit Head', IsLeader: true },
  { Id: TEAM_LEADER, Name: 'Team Leader', IsLeader: true },
];

const group = (Id: number, GroupTypeId: number, Name: string, ParentGroupId: number | null = null, IsActive = true) => ({
  Id,
  GroupTypeId,
  Name,
  ParentGroupId,
  IsActive,
});

const GLOBAL_STAFF = group(46, 28, 'Global Staff');
const MANILA_STAFF = group(900, 28, 'Made-up Manila staff', 32893);
const BRISBANE_STAFF = group(901, 28, 'Made-up Brisbane staff', 32898);
const CLOSED_MANILA_STAFF = group(902, 28, 'Made-up closed Manila staff', 32893, false);
const MANILA_DEPARTMENT_ADMINS = group(57919, 28, 'MNL Department Admins');
const ALL_DEPARTMENT_ADMINS = group(103375, 28, 'GLB Department Admins');
const USHERS = group(910, 23, 'Made-up Ushers Team', 57);
const KIDS_TEAM = group(19098, 23, 'MNL Favor Kids Team', 57);
const KIDS_CHECK_IN = group(911, 23, 'Made-up Kids Check-in Team', KIDS_TEAM.Id);
const GROW_TEAM = group(19108, 23, 'MNL Grow Team', 57);

export const GROUPS = [
  GLOBAL_STAFF,
  MANILA_STAFF,
  BRISBANE_STAFF,
  CLOSED_MANILA_STAFF,
  MANILA_DEPARTMENT_ADMINS,
  ALL_DEPARTMENT_ADMINS,
  USHERS,
  KIDS_TEAM,
  KIDS_CHECK_IN,
  GROW_TEAM,
];

export const GROW_SCHEDULE = {
  Id: 801,
  Name: 'Grow Basics',
  IsActive: true,
  iCalendarContent: 'BEGIN:VEVENT\nDTSTART:20261222T190000\nRRULE:FREQ=WEEKLY;BYDAY=TU\nEND:VEVENT',
};
export const SERVICE_SCHEDULE = {
  Id: 40,
  Name: 'Made-up Sunday 10AM',
  IsActive: true,
  WeeklyTimeOfDay: '10:00:00',
  iCalendarContent: 'BEGIN:VEVENT\nDTSTART:20261227T100000\nDTEND:20261227T113000\nRRULE:FREQ=WEEKLY;BYDAY=SU\nEND:VEVENT',
};

/** The Manila serving groups people are scheduled into, and the two dates they are scheduled on. Both are past. */
export const SERVING_GROUPS = [
  { Id: 70, CampusId: 1 },
  { Id: 71, CampusId: 1 },
];
export const OCCURRENCES = {
  service: { Id: 500, ScheduleId: SERVICE_SCHEDULE.Id, OccurrenceDate: '2026-12-27T00:00:00', GroupId: 70 },
  grow: { Id: 501, ScheduleId: GROW_SCHEDULE.Id, OccurrenceDate: '2026-12-22T00:00:00', GroupId: 71 },
};

export type MadeUpPerson = {
  id: number;
  campusId: number;
  teams?: [group: { Id: number; GroupTypeId: number }, roleId: number][];
  /** A second Rock record of the same person, which holds the teams. */
  secondId?: number;
  serves?: keyof typeof OCCURRENCES;
  inactive?: boolean;
  /** The sign-in names a record that Rock does not have. */
  notInRock?: boolean;
};

export const PEOPLE = {
  'global-editor': { id: 201, campusId: 1, teams: [[GLOBAL_STAFF, MEMBER]] },
  'campus-editor': { id: 202, campusId: 1, teams: [[MANILA_STAFF, MEMBER]] },
  'campus-viewer': { id: 203, campusId: 1, teams: [[GROW_TEAM, MEMBER]] },
  'grow-editor': { id: 204, campusId: 1, teams: [[GROW_TEAM, UNIT_HEAD]] },
  'rostered-grow-viewer': { id: 205, campusId: 1, serves: 'grow' },
  'rostered-viewer': { id: 206, campusId: 1, serves: 'service' },
  'kids-team-member': { id: 207, campusId: 1, secondId: 307, teams: [[KIDS_CHECK_IN, MEMBER]] },
  'global-staff-viewer': { id: 208, campusId: 1, teams: [[ALL_DEPARTMENT_ADMINS, MEMBER]] },
  'department-admin-viewer': { id: 209, campusId: 1, teams: [[MANILA_DEPARTMENT_ADMINS, MEMBER]] },
  'team-leader': { id: 210, campusId: 1, teams: [[USHERS, TEAM_LEADER]] },
  'team-member': { id: 211, campusId: 1, teams: [[USHERS, MEMBER]] },
  'no-role': { id: 212, campusId: 1 },
  'no-rock-record': { id: 213, campusId: 1, notInRock: true },
  inactive: { id: 214, campusId: 1, inactive: true, teams: [[MANILA_STAFF, MEMBER]] },
  'switched-off-group': { id: 217, campusId: 1, teams: [[CLOSED_MANILA_STAFF, MEMBER]] },
  'other-campus': { id: 215, campusId: 2, teams: [[BRISBANE_STAFF, MEMBER]] },
  'role-taken-away': { id: 216, campusId: 1, teams: [[MANILA_STAFF, MEMBER]] },
} satisfies Record<string, MadeUpPerson>;

export type Role = keyof typeof PEOPLE;
export const ROLES = Object.keys(PEOPLE) as Role[];

export const emailOf = (role: Role): string => `${role}@example.test`;
