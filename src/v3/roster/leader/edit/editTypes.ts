import type { GridOccurrence, GridPosition, PickerCandidate } from '@/lib/v3/roster/leader/leaderTypes';
import type { LeaderWriteAction, LeaderWriteData, LeaderWriteResult } from '@/lib/v3/roster/leader/write/writeTypes';
import type { PhotoHint } from '../leaderModel';
import type { LeaderLoaders } from '../types';
import type {
  assignLeaderPerson,
  markLeaderAssignmentAccepted,
  moveLeaderAssignment,
  removeLeaderAssignment,
  resendLeaderConfirmation,
} from '@/server-actions/v3/roster/leader/write/leaderWriteActions';

/**
 * What the editor reads and writes. The app passes the server actions (each rechecks who leads the
 * team on every call), fixtures pass fakes. Reads come from the leader views' own loaders.
 */
export interface LeaderEditServices {
  grid: LeaderLoaders['grid'];
  people: NonNullable<LeaderLoaders['people']>;
  assign: typeof assignLeaderPerson;
  remove: typeof removeLeaderAssignment;
  move: typeof moveLeaderAssignment;
  resend: typeof resendLeaderConfirmation;
  markAccepted: typeof markLeaderAssignmentAccepted;
  /**
   * Sends changes a leaving page had not sent yet in one request that outlives it, and answers
   * with one result each. Without it (fixtures) they are sent one at a time like any other.
   */
  sendAway?(changes: AwayChange[]): Promise<(LeaderWriteResult<LeaderWriteData> | null)[]>;
}

/** One unsent change as it travels in such a request. */
export interface AwayChange {
  action: LeaderWriteAction;
  request: object;
  /** An earlier change to the same person or cell is still unanswered. */
  follows?: true;
  /** That earlier change is a removal whose row Rock would give to this one: the entry to see gone first. */
  awaits?: { groupId: number; attendanceId: number; date: string };
}

/** One position at one service: where an assignment sits or is going. */
export interface Place {
  locationId: number;
  position: string;
  scheduleId: number;
  service: string;
  setUp?: string;
  startTime: string | null;
  /** Campus-local `YYYY-MM-DD`. */
  date: string;
  /** With the zone, what the clash rules need to mark a person's other services. */
  endTime?: string | null;
  timeZone?: string;
}

export interface Person extends PhotoHint {
  personId: number;
  name: string;
}

/** A person already in the roster: the entry the leader manages. */
export interface Subject extends Omit<Person, 'personId'> {
  attendanceId: number;
  personId: number | null;
}

/** The one change a leader is about to confirm. */
export type Change =
  /** `others`: people already in the place, who all stay. */
  | { action: 'assign'; person: Person; to: Place; others: number }
  | { action: 'move'; subject: Subject; from: Place; to: Place }
  | {
      action: 'resend' | 'mark-accepted' | 'remove';
      subject: Subject;
      at: Place;
    };

export type OccupantAction = 'mark-accepted' | 'resend' | 'move' | 'remove';

/** A cell a person can be put in, for Move and for Member schedule's Assign. */
export interface Destination {
  key: string;
  place: Place;
  assigned: number;
  occurrence: GridOccurrence;
  position: GridPosition;
}

/** A picker row: who, and the one line under their name. */
export interface PickerRow {
  candidate: PickerCandidate;
  /** Blackout: shown, subdued, never selectable. */
  blocked: boolean;
  note: { tone: 'blackout' | 'conflict'; text: string } | null;
}
