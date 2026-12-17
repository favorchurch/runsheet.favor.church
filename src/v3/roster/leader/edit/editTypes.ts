import type {
  GridOccupant,
  GridOccurrence,
  GridPosition,
  LeaderReadResult,
  PickerCandidate,
  PickerResult,
  TeamGrid,
} from '@/lib/v3/roster/leader/leaderTypes';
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
}

export type GridRead = LeaderReadResult<TeamGrid>;
export type PeopleRead = LeaderReadResult<PickerResult>;

/** One position at one service: where an assignment sits or is going. */
export interface Place {
  locationId: number;
  position: string;
  scheduleId: number;
  service: string;
  startTime: string | null;
  /** Campus-local `YYYY-MM-DD`. */
  date: string;
}

export interface Person {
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

export type { GridOccupant };
