import type {
  GridOccupant,
  GridOccurrence,
  GridPosition,
  LeaderReadResult,
  LeaderScope,
  LeaderTeam,
  PickerResult,
  TeamGrid,
} from '@/lib/v3/roster/leader/leaderTypes';
import type { RosterPerson } from './leaderModel';

export type { LeaderScope, LeaderTeam, TeamGrid };

/** The three sibling Roster views. Volunteers only ever see `mine`. */
export type LeaderView = 'mine' | 'team' | 'member';

/** The reads the leader views make. The app passes the server actions, fixtures pass fakes. */
export interface LeaderLoaders {
  grid(input: { groupId: number; from: string; to: string }): Promise<LeaderReadResult<TeamGrid>>;
  /**
   * Who may serve one position at one service, with blackouts. Member schedule reads team members
   * (empty query) and a guest's blackouts (their name) from it. Optional: without it the member
   * list is the people scheduled in the grid and no blackout line shows.
   */
  people?(input: { groupId: number; locationId: number; scheduleId: number; date: string; query?: string }): Promise<
    LeaderReadResult<PickerResult>
  >;
}

/** What the leader tapped: the picker (T4) opens from this. */
export type LeaderEditTarget =
  /** A Team grid cell: one position at one service. Occupied cells add, never replace. */
  | { kind: 'cell'; team: LeaderTeam; occurrence: GridOccurrence; position: GridPosition; occupants: GridOccupant[] }
  /** One of a member's duties in Member schedule. */
  | { kind: 'duty'; team: LeaderTeam; occurrence: GridOccurrence; position: GridPosition; occupant: GridOccupant }
  /** Assign on a date in Member schedule: the picker asks for the time, then the position. */
  | { kind: 'member-day'; team: LeaderTeam; date: string; person: RosterPerson; occurrences: GridOccurrence[] };

export interface LeaderEditContext {
  /** The control that opened the picker, for focus return. */
  origin: HTMLElement | null;
  /** Re-reads the team grid after a confirmed write. */
  reload: () => void;
}

/** The hook point the picker is wired to. Without it the views are read-only and show no Edit. */
export type OnLeaderEdit = (target: LeaderEditTarget, context: LeaderEditContext) => void;

/** Fixtures: start the leader views in a given state. */
export interface LeaderInitial {
  view?: LeaderView;
  campus?: LeaderTeam['campus'];
  groupId?: number;
  start?: string;
  past?: boolean;
  edit?: boolean;
  personId?: number;
}
