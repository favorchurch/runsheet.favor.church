/**
 * Leader roster (Runsheet V3): the shapes a team leader's read surfaces return.
 *
 * Every read answers with a LeaderReadResult. Rock refusing the app's key
 * (401 or 403) is its own failure kind that names the call, so a refused
 * read can never look like an empty roster.
 */
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { AssignmentStatus } from '@/lib/v3/roster/rosterModel';

/** A Rock lookup that only decorates the answer failed, and its fallback was used instead. */
export interface LookupNotice {
  /** The Rock call, e.g. `GET /Locations`. */
  call: string;
  /** The refusing status (401 or 403), or null for any other failure. */
  status: number | null;
}

/** A GroupType 23 serving team the signed-in person leads. */
export interface LeaderTeam {
  groupId: number;
  name: string;
  /** The team's campus, from its Rock campus or its place under a campus ministry root. */
  campus: RunsheetCampusCode | null;
  /** The campus's IANA zone. Dates and times stay campus-local strings. */
  timeZone: string;
}

export interface LeaderScope {
  personId: number;
  isLeader: boolean;
  teams: LeaderTeam[];
  /** Campuses that have at least one led team, in team order. */
  campuses: RunsheetCampusCode[];
  /** Rock's leader-role lookup failed and the fallback role ids decided leadership. */
  usedLeaderRoleFallback: boolean;
  degraded: LookupNotice[];
}

export type LeaderFailureKind = 'signed-out' | 'no-person' | 'not-found' | 'invalid' | 'read-failed';

export type LeaderReadFailure =
  | { ok: false; kind: LeaderFailureKind; error: string }
  | {
      ok: false;
      kind: 'refused';
      /** The Rock call that was refused, e.g. `GET /PersonScheduleExclusions`. */
      call: string;
      status: number;
      error: string;
    };

export type LeaderReadResult<T> = { ok: true; data: T } | LeaderReadFailure;

/** One of the team's Rock scheduling locations (a Group Scheduler position). */
export interface GridPosition {
  locationId: number;
  name: string;
  /** The active and inactive schedules Rock links to this position. */
  scheduleIds: number[];
}

export interface GridOccupant {
  /** Rock Attendance id. */
  attendanceId: number;
  personId: number | null;
  name: string;
  status: AssignmentStatus;
  declineReasonId: number | null;
  /** Two letters to draw when there is no picture. */
  initials?: string;
  /** Rock holds a profile photo for this person. The picture comes from the signed-in photo route. */
  hasPhoto?: boolean;
}

export interface GridCell {
  locationId: number;
  occupants: GridOccupant[];
  /** Empty, or every occupant declined. Capacity plays no part. */
  gap: boolean;
}

/** One service on one date for the team, with a cell for each position the schedule is linked to. */
export interface GridOccurrence {
  /** `<scheduleId>:<date>`. Two services at the same time stay separate. */
  key: string;
  scheduleId: number;
  service: string;
  /** Set when the day has an ingress or egress at two venues (setUpTimes). */
  setUp?: string;
  /** Campus-local `YYYY-MM-DD`. */
  date: string;
  /** Campus-local `HH:MM`, or null when the schedule has no time. */
  startTime: string | null;
  endTime: string | null;
  timeZone: string;
  cells: GridCell[];
  gapCount: number;
}

export interface TeamGrid {
  team: LeaderTeam;
  from: string;
  to: string;
  positions: GridPosition[];
  occurrences: GridOccurrence[];
  /**
   * Active schedules wired to a position whose repeat rule (monthly, yearly)
   * this roster cannot expand into dates. They have no occurrences here, so
   * the leader is told instead of seeing the service missing.
   */
  unsupportedSchedules: { scheduleId: number; service: string }[];
  degraded: LookupNotice[];
}

/** Rock refused the app's key on a read. */
export type LeaderRefusal = Extract<LeaderReadFailure, { kind: 'refused' }>;

export type PickerSource = 'team-member' | 'guest';

/** A scheduled assignment that overlaps the service being filled. */
export interface PickerConflict {
  attendanceId: number;
  /** The same service on the same date, as opposed to a different service that overlaps in time. */
  sameService: boolean;
  sameTeam: boolean;
  team: string;
  role: string;
  service: string;
  campus: RunsheetCampusCode | null;
  date: string;
  startTime: string | null;
  endTime: string | null;
  status: Exclude<AssignmentStatus, 'declined'>;
}

export interface PickerBlackout {
  /** Rock's reason for the blackout, or "Unavailable" when it holds none. */
  reason: string;
}

export interface PickerCandidate {
  personId: number;
  /** Name only. No contact data is ever read or returned. */
  name: string;
  campus: RunsheetCampusCode | null;
  source: PickerSource;
  initials?: string;
  /** A team member with a profile photo. Never set for a guest found by search. */
  hasPhoto?: boolean;
  /** A team member's role names in this team, in Rock's role order. Empty for a guest or when no name is known. */
  roles: string[];
  blackout: PickerBlackout | null;
  /** True when the person cannot be assigned: a blackout, or already in this position at this service. */
  unassignable: boolean;
  unassignableReason: 'blackout' | 'already-assigned' | null;
  conflicts: PickerConflict[];
}

export interface PickerResult {
  team: LeaderTeam;
  position: { locationId: number; name: string };
  occurrence: { scheduleId: number; service: string; date: string; startTime: string | null; endTime: string | null; timeZone: string };
  query: string;
  candidates: PickerCandidate[];
  /** More people matched than were listed. Narrow the search. */
  truncated: boolean;
  degraded: LookupNotice[];
}
