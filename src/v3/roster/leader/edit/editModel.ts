/**
 * Rules of the leader editor (R3c): which actions a status offers, which cells a person can move or
 * be assigned to, how picker rows read, and which answer of a refused write leads where. Pure.
 */
import type {
  GridOccupant,
  GridOccurrence,
  GridPosition,
  PickerConflict,
  PickerResult,
  TeamGrid,
} from '@/lib/v3/roster/leader/leaderTypes';
import type { LeaderWriteFailure } from '@/lib/v3/roster/leader/write/writeTypes';
import type { AssignmentStatus } from '@/lib/v3/roster/rosterModel';
import { setUpLabel, type SetUpNamed } from '@/lib/v3/roster/setUpTimes';
import { clockLabel } from '../../model';
import { dayLabel, photoHint, spokenService, timeLabel } from '../leaderModel';
import { staying } from '../saves/gridOps';
import type { Change, Destination, OccupantAction, Place, PickerRow, Subject } from './editTypes';

export function placeOf(position: Pick<GridPosition, 'locationId' | 'name'>, occurrence: GridOccurrence): Place {
  return {
    locationId: position.locationId,
    position: position.name,
    scheduleId: occurrence.scheduleId,
    service: occurrence.service,
    ...(occurrence.setUp ? { setUp: occurrence.setUp } : {}),
    startTime: occurrence.startTime,
    date: occurrence.date,
    endTime: occurrence.endTime,
    timeZone: occurrence.timeZone,
  };
}

/** "Sunday AM 9AM", "Ingress", or the service name alone when Rock holds no time. */
export function serviceTime(place: SetUpNamed & Pick<Place, 'startTime'>): string {
  return spokenService(place);
}

/** "Camera 2 · Sun 20 Dec · Sunday AM 9:00 AM" */
export function placeLine(place: Place): string {
  return `${place.position} · ${dayLabel(place.date)} · ${serviceTime(place)}`;
}

/** "Sun 20 Dec · Sunday AM 9:00 AM": the line before a position is chosen. */
export function slotLine(occurrence: Pick<GridOccurrence, 'date' | 'service' | 'setUp' | 'startTime'>): string {
  return `${dayLabel(occurrence.date)} · ${serviceTime(occurrence)}`;
}

export const ACTION_LABEL: Record<OccupantAction, string> = {
  'mark-accepted': 'Mark accepted',
  resend: 'Resend confirmation',
  move: 'Move',
  remove: 'Remove',
};

/** Pending: resend, mark accepted, move, remove. Accepted: move, remove. Declined: mark accepted, move, remove. */
export function actionsFor(status: AssignmentStatus): OccupantAction[] {
  if (status === 'needs-response') return ['mark-accepted', 'resend', 'move', 'remove'];
  if (status === 'declined') return ['mark-accepted', 'move', 'remove'];
  return ['move', 'remove'];
}

export const subjectOf = (occupant: GridOccupant): Subject => ({
  attendanceId: occupant.attendanceId,
  personId: occupant.personId,
  name: occupant.name,
  ...photoHint(occupant),
});

/**
 * The cells a person can go to on one date, open positions first. A cell they already hold (unless
 * declined) is left out, so nobody is offered a duplicate. `onlyScheduleId` keeps one service (Member
 * schedule picks the time first), `except` leaves out where they are now (Move).
 */
export function destinationsFor(
  grid: Pick<TeamGrid, 'occurrences' | 'positions'>,
  date: string,
  personId: number | null,
  filter: {
    onlyScheduleId?: number;
    except?: { locationId: number; scheduleId: number };
  } = {},
): Destination[] {
  const found: Destination[] = [];
  for (const occurrence of grid.occurrences) {
    if (occurrence.date !== date) continue;
    if (filter.onlyScheduleId !== undefined && occurrence.scheduleId !== filter.onlyScheduleId) continue;
    for (const position of grid.positions) {
      const cell = occurrence.cells.find((c) => c.locationId === position.locationId);
      if (!cell) continue;
      const here = filter.except?.locationId === position.locationId && filter.except.scheduleId === occurrence.scheduleId;
      const stay = staying(cell.occupants);
      const holds = personId !== null && stay.some((o) => o.personId === personId && o.status !== 'declined');
      if (here || holds) continue;
      found.push({
        key: `${occurrence.scheduleId}:${position.locationId}`,
        place: placeOf(position, occurrence),
        // Someone who declined does not fill the place.
        assigned: stay.filter((o) => o.status !== 'declined').length,
        occurrence,
        position,
      });
    }
  }
  // Empty cells first; the grid's own order holds within each group.
  return [...found.filter((d) => d.assigned === 0), ...found.filter((d) => d.assigned > 0)];
}

/** "Camera 1 · 11:30 AM · Open" or "... · 2 assigned". */
export function destinationLabel(d: Destination): string {
  const time = timeLabel(d.occurrence);
  return `${d.place.position} · ${time} · ${d.assigned === 0 ? 'Open' : `${d.assigned} assigned`}`;
}

/** "Director at 9:00 AM" for your own team's position, "Kids · Check-in at 9:00 AM" for another team's. */
export function conflictText(c: PickerConflict): string {
  const setUp = setUpLabel(c);
  const service = setUp ?? c.service;
  const what = (c.sameTeam ? c.role : [c.team, c.role].filter(Boolean).join(' · ')) || service;
  const time = setUp ?? clockLabel(c.startTime);
  return time && what !== time ? `${what} at ${time}` : what;
}

export function conflictLines(conflicts: PickerConflict[]): string[] {
  return conflicts.map((c) => `Conflict · ${conflictText(c)}`);
}

/**
 * Team members, then guests. Everyone already in the cell is left out (they are listed above the
 * search and managed there). A blackout row stays, subdued with its reason, and is not selectable.
 */
export function pickerRows(
  result: Pick<PickerResult, 'candidates'>,
  occupants: Pick<GridOccupant, 'personId'>[],
): { team: PickerRow[]; guests: PickerRow[] } {
  const inCell = new Set(staying(occupants).map((o) => o.personId).filter((id): id is number => id !== null));
  const rows: PickerRow[] = result.candidates
    .filter((c) => !inCell.has(c.personId) && c.unassignableReason !== 'already-assigned')
    .map((candidate) => {
      const blocked = candidate.blackout !== null;
      const note: PickerRow['note'] = blocked
        ? {
            tone: 'blackout',
            text: `Unavailable · ${candidate.blackout?.reason ?? 'Unavailable'}`,
          }
        : candidate.conflicts.length
          ? {
              tone: 'conflict',
              text:
                conflictLines(candidate.conflicts)[0] +
                (candidate.conflicts.length > 1 ? ` (+${candidate.conflicts.length - 1} more)` : ''),
            }
          : null;
      return { candidate, blocked, note };
    });
  return {
    team: rows.filter((r) => r.candidate.source === 'team-member'),
    guests: rows.filter((r) => r.candidate.source === 'guest'),
  };
}

/** What a person's availability says about a place, from a picker read for that place. */
export interface Availability {
  warnings: string[];
  /** A blackout: the assignment cannot go ahead. */
  blocked: string | null;
}

export const FREE: Availability = { warnings: [], blocked: null };

/** `ignoring`: the assignment being moved, which is going away and so is no conflict with its own move. */
export function availabilityOf(result: Pick<PickerResult, 'candidates'>, personId: number, ignoring?: number): Availability {
  const c = result.candidates.find((x) => x.personId === personId);
  if (!c) return FREE;
  return {
    warnings: conflictLines(c.conflicts.filter((x) => x.attendanceId !== ignoring)),
    blocked: c.blackout ? `Unavailable · ${c.blackout.reason}` : null,
  };
}

/** The sentence a confirmed change gets in its toast. */
export function savedMessage(change: Change): string {
  switch (change.action) {
    case 'assign':
      return `${change.person.name} added. Pending until they respond.`;
    case 'move':
      return `Moved ${change.subject.name} to ${change.to.position} · ${serviceTime(change.to)}. Pending until they respond.`;
    case 'resend':
      return 'Confirmation sent';
    case 'mark-accepted':
      return `${change.subject.name} marked accepted`;
    case 'remove':
      return `${change.subject.name} removed`;
  }
}

/** What the leader reads for a 401 or 403 from Rock. The server's own words name the Rock call. */
const NOT_ALLOWED = 'Rock doesn’t allow this change. Message the app’s admin.';
const CONFIRMATION_NOT_ALLOWED = 'Rock doesn’t allow the confirmation request to be sent. Message the app’s admin.';

/** Where a refused or failed write leads. */
export type Outcome =
  /** Nothing applied: ask again under the same request id. */
  | { kind: 'retry'; title: string; message: string }
  /** Another assignment overlaps: back to the review with the warning, and an explicit override. */
  | { kind: 'conflict'; lines: string[] }
  /** A blackout or a refusal: asking again would not help. */
  | { kind: 'blocked'; title: string; message: string }
  /** The roster is not where the leader saw it, or may have changed: read it again. */
  | { kind: 'stale'; title: string; message: string }
  /** The change applied but Rock's confirmation request did not go out. */
  | { kind: 'unsent'; message: string; attendanceId: number | null };

export function outcomeOf(failure: LeaderWriteFailure): Outcome {
  switch (failure.kind) {
    case 'refused':
      if (failure.move && failure.move.added)
        return {
          kind: 'stale',
          title: 'Rock refused part of this move',
          message: 'Rock couldn’t finish this move. Refresh to see where things stand.',
        };
      return { kind: 'blocked', title: 'Rock refused this change', message: NOT_ALLOWED };
    case 'write-failed':
      if (failure.move?.added)
        return {
          kind: 'stale',
          title: 'Move not finished',
          message: failure.error,
        };
      return {
        kind: 'retry',
        title: 'Rock did not save this change',
        message: failure.error,
      };
    case 'read-failed':
      return {
        kind: 'retry',
        title: 'Couldn’t reach Rock',
        message: failure.error,
      };
    case 'conflict':
      return { kind: 'conflict', lines: conflictLines(failure.conflicts) };
    case 'blackout':
      return { kind: 'blocked', title: 'Unavailable', message: failure.error };
    case 'unconfirmed':
      return {
        kind: 'stale',
        title: 'Couldn’t confirm this change',
        message: failure.error,
      };
    case 'partial':
      return {
        kind: 'stale',
        title: 'Move not finished',
        message: failure.error,
      };
    case 'duplicate':
    case 'stale':
    case 'past':
    case 'not-running':
      return {
        kind: 'stale',
        title: 'This roster has changed',
        message: failure.error,
      };
    case 'confirmation-not-sent':
      // The server words it: an applied change says "use Resend", a resend that did not go says "try again".
      return {
        kind: 'unsent',
        message: failure.reason === 'refused' ? CONFIRMATION_NOT_ALLOWED : failure.error,
        attendanceId: failure.saved.attendanceId,
      };
    default:
      return {
        kind: 'blocked',
        title: 'Couldn’t save this change',
        message: failure.error,
      };
  }
}

let counter = 0;

/** One id per confirmed action. A retry after a lost answer reuses it, so Rock is never written twice. */
export function newRequestId(): string {
  counter += 1;
  return `v3-${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
