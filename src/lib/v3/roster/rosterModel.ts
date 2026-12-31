/**
 * Personal Rock roster (Runsheet V3): the pure rules behind the signed-in
 * person's Group Scheduler assignments and their responses.
 *
 * Everything here works on plain strings. Dates are `YYYY-MM-DD` and times
 * `HH:MM` exactly as Rock stores them for the campus (Rock keeps org-local
 * time and schedules carry their campus's local clock), so nothing is passed
 * through `Date` and the server's time zone never moves a service.
 */
import { channelRosterKey, KIDS_ROSTER_KEY_PREFIX, rosterKey } from '@/lib/rosterAccess';
import type { GrowSchedule } from '@/lib/growRunsheets';
import { matchGrowRunsheet } from '@/lib/growRunsheets';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { getRunsheetTimeZone } from '@/lib/runsheetLiveProgress';
import { REASON_ONLY_DECLINE, REASON_REQUIRED_MESSAGE, REASON_INVALID } from '@/v3/roster/responseMessages';

export type AssignmentStatus = 'needs-response' | 'confirmed' | 'declined';
export type RosterResponse = 'accept' | 'decline' | 'cancel';

export interface DeclineReasonOption {
  id: number;
  label: string;
}

/** A runsheet the signed-in person may open. Absent when none exists or they may not view it. */
export interface AssignmentRunsheet {
  channelId: number;
  title: string;
}

export interface MyAssignment {
  /** Rock Attendance id: the handle for responding. */
  attendanceId: number;
  /** Service date, campus-local, `YYYY-MM-DD`. */
  date: string;
  /** Service start, campus-local, `HH:MM` (24h). Null when Rock has no time for the schedule. */
  startTime: string | null;
  /** Service end, campus-local, `HH:MM` (24h), when the schedule has one. */
  endTime: string | null;
  /**
   * Call time, campus-local, `HH:MM`. Rock has no call-time field on teams or
   * schedules today, so this is null until one exists; the UI omits the line.
   */
  callTime: string | null;
  campus: RunsheetCampusCode | null;
  /** The campus's IANA zone, for labels such as "Times are in Asia/Manila". */
  timeZone: string;
  /** Rock Schedule name, e.g. "MNL Crowne 11:30AM". */
  service: string;
  /** Set when the day has an ingress or egress at two venues (setUpTimes). */
  setUp?: string;
  /** Group Scheduler role: the Rock Location the person is placed in. */
  role: string;
  /** Rock Group (serving team) name. */
  team: string;
  /** The role location's parent location (venue), when Rock has one. */
  place: string | null;
  status: AssignmentStatus;
  /** The team's group type asks for a reason when someone declines. */
  requiresDeclineReason: boolean;
  declineReasons: DeclineReasonOption[];
  /** The reason Rock holds for a declined assignment. */
  declineReasonId: number | null;
  runsheet: AssignmentRunsheet | null;
}

export interface MyAssignmentsResult {
  success: boolean;
  assignments: MyAssignment[];
  error?: string;
}

export interface RespondToAssignmentResult {
  /** True only when Rock's read-back shows the status the response asked for. */
  success: boolean;
  /**
   * The status read back from Rock after the attempt, or the status Rock held
   * before it when the read-back failed. Null when the assignment is not the
   * caller's or no longer exists.
   */
  status: AssignmentStatus | null;
  declineReasonId: number | null;
  error?: string;
  failureKind?: 'refused' | 'temporary' | 'other';
}

/** The number on the Roster badge, whose it is and when Rock was read (ISO). */
export interface RosterCount {
  personId: number;
  /** Upcoming assignments (campus-local today onward) still waiting on a response. */
  count: number;
  readAt: string;
}

export type RosterCountResult = ({ success: true } & RosterCount) | { success: false; error: string };

/**
 * Rock's `RSVP` enum (`Rock.Model.RSVP`): No = 0, Yes = 1, Maybe = 2,
 * Unknown = 3 (see server-actions/internal/rockRosterQueries). REST normally
 * sends the number; the name is accepted too so a serializer change cannot
 * turn a decline into a confirmation.
 */
const RSVP_BY_NAME: Record<string, number> = { no: 0, yes: 1, maybe: 2, unknown: 3 };
export const RSVP_NO = 0;
export const RSVP_YES = 1;

export function rsvpCode(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) return Number(trimmed);
    return RSVP_BY_NAME[trimmed.toLowerCase()] ?? null;
  }
  return null;
}

export interface AttendanceFlags {
  RSVP?: unknown;
  RequestedToAttend?: unknown;
  ScheduledToAttend?: unknown;
}

/**
 * The person's status on one Group Scheduler attendance, or null when the row
 * is no longer an assignment (Rock's ScheduledPersonRemove keeps the row with
 * both flags false and RSVP Unknown). Only Rock's RSVP decides confirmed and
 * declined. A decline counts whatever the flags say: ScheduledPersonDecline
 * clears ScheduledToAttend, so a row scheduled without a request reads back
 * with both flags false and RSVP No.
 */
export function assignmentStatus(row: AttendanceFlags): AssignmentStatus | null {
  const rsvp = rsvpCode(row.RSVP);
  if (rsvp === RSVP_NO) return 'declined';
  if (row.RequestedToAttend !== true && row.ScheduledToAttend !== true) return null;
  return rsvp === RSVP_YES ? 'confirmed' : 'needs-response';
}

/** The Roster badge's number: assignments dated today or later on their own campus's clock that still need a response. */
export function needsResponseCount(assignments: Pick<MyAssignment, 'date' | 'campus' | 'status'>[], now: Date): number {
  return assignments.filter((a) => a.status === 'needs-response' && a.date >= campusToday(a.campus, now)).length;
}

/** The response is already in place, so a retry or double tap needs no write. */
export function alreadyAnswered(input: {
  response: RosterResponse;
  status: AssignmentStatus;
  reasonValueId: number | null;
  currentReasonId: number | null;
}): boolean {
  if (input.status !== expectedStatus(input.response)) return false;
  if (!isDeclineResponse(input.response)) return true;
  return input.reasonValueId === null || input.reasonValueId === input.currentReasonId;
}

/** The status each response moves to, and the statuses it may start from. */
const TRANSITIONS: Record<RosterResponse, { from: AssignmentStatus[]; to: AssignmentStatus }> = {
  // Accept a request, or "Accept instead" after declining.
  accept: { from: ['needs-response', 'declined'], to: 'confirmed' },
  decline: { from: ['needs-response'], to: 'declined' },
  // "I can no longer serve" after accepting.
  cancel: { from: ['confirmed'], to: 'declined' },
};

export function expectedStatus(response: RosterResponse): AssignmentStatus {
  return TRANSITIONS[response].to;
}

export function canRespond(response: RosterResponse, status: AssignmentStatus): boolean {
  return TRANSITIONS[response].from.includes(status);
}

export function isDeclineResponse(response: RosterResponse): boolean {
  return expectedStatus(response) === 'declined';
}

/**
 * Server-side reason rule for a response. Returns the user-facing error, or
 * null when the response may be sent to Rock.
 */
export function declineReasonError(input: {
  response: RosterResponse;
  requiresReason: boolean;
  reasonValueId: number | null | undefined;
  options: DeclineReasonOption[];
}): string | null {
  const { response, requiresReason, reasonValueId, options } = input;
  const hasReason = reasonValueId !== null && reasonValueId !== undefined;
  if (!isDeclineResponse(response)) {
    return hasReason ? REASON_ONLY_DECLINE : null;
  }
  if (!hasReason) {
    return requiresReason ? REASON_REQUIRED_MESSAGE : null;
  }
  return options.some((o) => o.id === reasonValueId) ? null : REASON_INVALID;
}

/**
 * Rock's per-occurrence reason list (`AttendanceOccurrence.DeclineReasonValueIds`,
 * a comma list). Empty means every active reason applies.
 */
export function parseIdList(value: unknown): number[] {
  if (typeof value !== 'string') return [];
  return value
    .split(',')
    .map((part) => Number(part.trim()))
    .filter((id) => Number.isInteger(id) && id > 0);
}

export function declineReasonsFor(
  all: DeclineReasonOption[],
  occurrenceReasonIds: number[],
): DeclineReasonOption[] {
  if (occurrenceReasonIds.length === 0) return all;
  return all.filter((o) => occurrenceReasonIds.includes(o.id));
}

/** `HH:MM:SS` (or `HH:MM`) → `HH:MM`; anything else → null. */
export function clockTime(value: string | null | undefined): string | null {
  const m = /^(\d{2}):(\d{2})/.exec(value || '');
  return m ? `${m[1]}:${m[2]}` : null;
}

/** A schedule's DTEND time as `HH:MM`, read from its iCalendar text. */
export function icalEndTime(ical: string | null | undefined): string | null {
  const line = (ical || '').split(/\r?\n/).find((l) => /^DTEND[:;]/i.test(l));
  const m = /:\d{8}T(\d{2})(\d{2})/.exec(line || '');
  return m ? `${m[1]}:${m[2]}` : null;
}

/** `YYYY-MM-DD` from a Rock date or datetime string, without parsing it as a Date. */
export function isoDatePart(value: unknown): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(typeof value === 'string' ? value : '');
  return m ? m[1] : null;
}

export function campusTimeZone(campus: RunsheetCampusCode | null): string {
  return getRunsheetTimeZone(campus || '');
}

/** Today's date on the campus clock. */
export function campusToday(campus: RunsheetCampusCode | null, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: campusTimeZone(campus) }).format(now);
}

/** Shifts a `YYYY-MM-DD` by whole days in UTC arithmetic. */
export function addIsoDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  // An impossible date such as 2026-13-01 is an Invalid Date, and toISOString throws on it.
  if (Number.isNaN(d.getTime())) return 'Invalid Date';
  return d.toISOString().slice(0, 10);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_RANGE_DAYS = 400;

/** Validates a requested `{from, to}` window. Returns an error or null. */
export function rangeError(from: string, to: string): string | null {
  if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) return 'Dates must be YYYY-MM-DD.';
  if (addIsoDays(from, 0) !== from || addIsoDays(to, 0) !== to) return 'Dates must be real calendar dates.';
  if (to < from) return 'The end date is before the start date.';
  if (addIsoDays(from, MAX_RANGE_DAYS) < to) return `Ask for at most ${MAX_RANGE_DAYS} days at a time.`;
  return null;
}

/**
 * The key that binds an assignment to a runsheet title: the same
 * `[kids:]<campus>:<date>:<HH:MM:SS>` key rostered access uses, or a
 * `grow:<scheduleId>:<date>` key for Grow Course sessions.
 */
export function assignmentSlotKey(input: {
  campus: RunsheetCampusCode | null;
  date: string;
  startTime: string | null;
  scheduleId: number | null;
  growScheduleIds: ReadonlySet<number>;
  kidsScheduleIds: ReadonlySet<number>;
}): string | null {
  const { campus, date, startTime, scheduleId } = input;
  if (scheduleId !== null && input.growScheduleIds.has(scheduleId)) return `grow:${scheduleId}:${date}`;
  if (!campus || !startTime) return null;
  const time = startTime.length === 5 ? `${startTime}:00` : startTime;
  const kids = scheduleId !== null && input.kidsScheduleIds.has(scheduleId);
  return `${kids ? KIDS_ROSTER_KEY_PREFIX : ''}${rosterKey(campus, date, time)}`;
}

export function channelSlotKey(channelName: string, growSchedules: GrowSchedule[]): string | null {
  const grow = matchGrowRunsheet(channelName, growSchedules);
  if (grow) return `grow:${grow.scheduleId}:${grow.date}`;
  return channelRosterKey(channelName);
}

const normalize = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Chooses the runsheet for one assignment among the viewable channels in its
 * slot. Slot keys carry no venue, so a channel whose title starts with the
 * service's venue prefix (`MNL Crowne` for "MNL Crowne 11:30AM") wins; the
 * first candidate is the fallback.
 */
export function pickRunsheet(
  candidates: { channelId: number; title: string }[],
  serviceName: string,
): AssignmentRunsheet | null {
  if (candidates.length === 0) return null;
  const service = normalize(serviceName);
  const venueMatch = candidates.find((c) => {
    const prefix = normalize(c.title.split('//')[0] || '');
    return prefix.length > 0 && service.startsWith(prefix);
  });
  const chosen = venueMatch ?? candidates[0];
  return { channelId: chosen.channelId, title: chosen.title };
}

export function compareAssignments(a: MyAssignment, b: MyAssignment): number {
  return (
    a.date.localeCompare(b.date) ||
    (a.startTime ?? '99:99').localeCompare(b.startTime ?? '99:99') ||
    a.attendanceId - b.attendanceId
  );
}
