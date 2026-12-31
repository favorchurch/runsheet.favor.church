/**
 * View rules for the personal roster on Home and Roster (SPEC section 6). Dates arrive as campus-local
 * `YYYY-MM-DD` and times as `HH:MM` (see src/lib/v3/roster/rosterModel), so every label here is
 * built from those strings with UTC arithmetic: the browser's time zone never moves a service.
 */
import type {
  AssignmentStatus,
  MyAssignment,
  RespondToAssignmentResult,
  RosterResponse,
} from '@/lib/v3/roster/rosterModel';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { setUpLabel, type SetUpNamed } from '@/lib/v3/roster/setUpTimes';

export type { AssignmentStatus, MyAssignment, RespondToAssignmentResult, RosterResponse };

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const CAMPUS_NAMES: Record<RunsheetCampusCode, string> = { MNL: 'Manila', BNE: 'Brisbane', SEL: 'Seoul' };

export interface DateParts {
  /** "Sunday" */
  weekday: string;
  /** "Sun" */
  weekdayShort: string;
  day: number;
  /** "December" */
  month: string;
  /** "Dec" */
  monthShort: string;
  year: number;
  isToday: boolean;
}

function utcDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

export function dateParts(iso: string, today?: string): DateParts {
  const d = utcDate(iso);
  const weekday = WEEKDAYS[d.getUTCDay()];
  const month = MONTHS[d.getUTCMonth()];
  return {
    weekday,
    weekdayShort: weekday.slice(0, 3),
    day: d.getUTCDate(),
    month,
    monthShort: month.slice(0, 3),
    year: d.getUTCFullYear(),
    isToday: today !== undefined && iso === today,
  };
}

/** "Sunday 13 December" */
export function longDate(iso: string): string {
  const p = dateParts(iso);
  return `${p.weekday} ${p.day} ${p.month}`;
}

/** "Thu 24 December" */
export function sheetDate(iso: string): string {
  const p = dateParts(iso);
  return `${p.weekdayShort} ${p.day} ${p.month}`;
}

/** "Thu 24 Dec" */
export function shortDate(iso: string): string {
  const p = dateParts(iso);
  return `${p.weekdayShort} ${p.day} ${p.monthShort}`;
}

/** `HH:MM` (24h) to Favor's house style, "9AM" or "6:30PM". Anything else gives an empty string. */
export function clockLabel(hhmm: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
  if (!m) return '';
  const hours = Number(m[1]);
  if (hours > 23 || Number(m[2]) > 59) return '';
  return `${hours % 12 || 12}${m[2] === '00' ? '' : ':' + m[2]}${hours >= 12 ? 'PM' : 'AM'}`;
}

/** Rock schedule names often end in the start time ("MNL Crowne 11:30AM"); the time is shown on its own. */
const TRAILING_TIME = /\s*\b\d{1,2}(?::\d{2})?\s*(?:am|pm)$/i;

/** The service's name without its time. An ingress or egress is the word alone. */
export function serviceName(a: SetUpNamed): string {
  const setUp = setUpLabel(a);
  if (setUp) return setUp;
  const name = a.service.replace(TRAILING_TIME, '').trim();
  return name || a.service.trim();
}

/** The start time to show, "9AM". Empty for an ingress or egress, and when Rock has no time for the schedule. */
export function startLabel(a: SetUpNamed & Pick<MyAssignment, 'startTime'>): string {
  return setUpLabel(a) ? '' : clockLabel(a.startTime);
}

/** "Sunday Service · 9AM", or the name alone when there is no time to show. */
export function serviceTitle(a: SetUpNamed & Pick<MyAssignment, 'startTime'>): string {
  const time = startLabel(a);
  return time ? `${serviceName(a)} · ${time}` : serviceName(a);
}

/** "FOH Engineer · Audio" */
export function roleLine(a: Pick<MyAssignment, 'role' | 'team'>): string {
  return [a.role, a.team].filter(Boolean).join(' · ');
}

/** "Main Auditorium, Manila", or what Rock has of it. Empty when it has neither. */
export function placeLabel(a: Pick<MyAssignment, 'place' | 'campus'>): string {
  return [a.place, a.campus ? CAMPUS_NAMES[a.campus] : null].filter(Boolean).join(', ');
}

/** Upcoming means the service date is today or later on the campus clock. */
export function upcoming(assignments: MyAssignment[], today: string): MyAssignment[] {
  return assignments.filter((a) => a.date >= today);
}

export interface HomeServing {
  /** The next assignment that is not declined. */
  next: MyAssignment | null;
  /** Other upcoming assignments still waiting on a response. */
  needsResponse: MyAssignment[];
  /** Failed responses on assignments that no longer need a response. */
  failed: MyAssignment[];
  /** Other upcoming confirmed assignments. */
  comingUp: MyAssignment[];
  /** Upcoming assignments of any status. */
  total: number;
}

/**
 * Splits the person's upcoming assignments (already in date order) for the Home serving section.
 * Failed responses remain visible even if the read-back no longer needs a response.
 */
export function homeServing(
  assignments: MyAssignment[],
  today: string,
  failed: (attendanceId: number) => boolean = () => false,
): HomeServing {
  const list = assignments.filter((a) => a.date >= today || failed(a.attendanceId));
  const next = list.find((a) => a.date >= today && a.status !== 'declined') ?? null;
  const others = list.filter((a) => a !== next);
  return {
    next,
    needsResponse: others.filter((a) => a.status === 'needs-response'),
    failed: others.filter((a) => a.status !== 'needs-response' && failed(a.attendanceId)),
    comingUp: others.filter((a) => a.status === 'confirmed' && !failed(a.attendanceId)),
    total: list.length,
  };
}

/* ---------- month grid ---------- */

/** Roster months a person can page through: this month and the next twelve. */
export const ROSTER_MONTHS = 12;

/** `YYYY-MM` */
export function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** "December 2026" */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** The month's days as `YYYY-MM-DD`, padded with nulls to whole Sunday-first weeks. */
export function monthCells(month: string): (string | null)[] {
  const [y, m] = month.split('-').map(Number);
  const startDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: startDow }, () => null);
  for (let d = 1; d <= days; d += 1) cells.push(`${month}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

export type Marker = 'solid' | 'hollow' | 'grey';

/** Solid confirmed, hollow needs response, grey declined (SPEC section 6, Roster). */
export const MARKER: Record<AssignmentStatus, Marker> = {
  confirmed: 'solid',
  'needs-response': 'hollow',
  declined: 'grey',
};

export const STATUS_WORD: Record<AssignmentStatus, string> = {
  confirmed: 'Confirmed',
  'needs-response': 'Needs response',
  declined: 'Declined',
};

/* ---------- filters ---------- */

export type StatusFilter = 'all' | AssignmentStatus;

export const STATUS_FILTERS: StatusFilter[] = ['all', 'needs-response', 'confirmed', 'declined'];

export function isStatusFilter(value: string): value is StatusFilter {
  return (STATUS_FILTERS as string[]).includes(value);
}

export interface RosterFilter {
  status: StatusFilter;
  /** A tapped day, `YYYY-MM-DD`, or null. */
  day: string | null;
}

/**
 * The Roster list: upcoming assignments, or every assignment on a tapped day (a past day included),
 * narrowed by the status select.
 */
export function filterRoster(assignments: MyAssignment[], filter: RosterFilter, today: string): MyAssignment[] {
  const base = filter.day ? assignments.filter((a) => a.date === filter.day) : upcoming(assignments, today);
  return filter.status === 'all' ? base : base.filter((a) => a.status === filter.status);
}

export function isFiltered(filter: RosterFilter): boolean {
  return filter.status !== 'all' || filter.day !== null;
}

/** Groups an ordered list under "December 2026" style headings, keeping order. */
export function groupByMonth(assignments: MyAssignment[]): { month: string; items: MyAssignment[] }[] {
  const groups: { month: string; items: MyAssignment[] }[] = [];
  for (const a of assignments) {
    const month = monthOf(a.date);
    const last = groups[groups.length - 1];
    if (last && last.month === month) last.items.push(a);
    else groups.push({ month, items: [a] });
  }
  return groups;
}

/* ---------- responses ---------- */

/**
 * What the screen shows while a response is in flight or after Rock did not take it. The
 * assignment's own status only ever changes to what Rock read back.
 */
export type ResponseUi =
  | { phase: 'sending'; response: RosterResponse; reasonValueId: number | null }
  | { phase: 'failed'; response: RosterResponse; reasonValueId: number | null; error: string; failureKind?: 'refused' | 'temporary' | 'other' };


/**
 * The assignment after a response attempt. Only a status Rock read back moves it: a failure with
 * no read-back (or an assignment that is no longer the person's) keeps the status it had.
 */
export function applyResult(a: MyAssignment, result: RespondToAssignmentResult): MyAssignment {
  if (result.status === null) return a;
  return { ...a, status: result.status, declineReasonId: result.declineReasonId };
}
