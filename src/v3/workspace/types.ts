import type {
  ActivityActionResult,
  ActivitySnapshot,
  DeleteActivityResult,
  MoveDirection,
} from '@/lib/v3/plan/types';
import type { ApplySectionChangeResult, SectionChange } from '@/lib/v3/sections/change/types';

/** A song shown on an activity: title, then key and BPM when Rock has them. */
export interface WorkspaceSong {
  id: number | string;
  title: string;
  key?: string;
  bpm?: string | number;
}

/** One change someone else made since the viewer last opened the service. */
export interface WorkspaceChange {
  /** The activity it touched, when it touched one that is still in the plan. */
  itemId?: number;
  /** Activity title as it reads now. */
  title: string;
  /** What changed, e.g. "Detail updated" or "Starts 10:29 AM, was 10:26 AM". */
  text: string;
  /** Relative time, e.g. "12 min ago". */
  when: string;
  by?: string;
  /** A start time that moved because of another change: shown without "Changed ... :". */
  shift?: boolean;
}

export interface WorkspaceChanges {
  items: WorkspaceChange[];
  /** Relative time of the newest change, e.g. "12 min ago". */
  latest: string;
  onMarkSeen?: () => void;
}

/**
 * Structural plan writes the timeline offers to editors. The real route binds the V3 plan server
 * actions to the channel; fixtures pass in-memory stand-ins. Every call is authorized on the server.
 */
export interface WorkspaceActions {
  addActivity(input: { afterItemId: number | null; title: string; durationMinutes?: number }): Promise<ActivityActionResult>;
  /**
   * `passing` is sent by Undo and Redo: the activities still to be passed, nearest first. The move answers
   * 'conflict' and writes nothing when Rock's order no longer has them there. With `whole` it goes past all of
   * them in one write; without, past the nearest.
   */
  moveActivity(input: { itemId: number; direction: MoveDirection; passing?: number[]; whole?: boolean }): Promise<ActivityActionResult>;
  duplicateActivity(input: { itemId: number }): Promise<ActivityActionResult>;
  /** `baseFields`: the activity as the person had it. One changed since stays, and the answer is a 'conflict'. */
  deleteActivity(input: { itemId: number; baseFields?: Record<string, string> }): Promise<DeleteActivityResult>;
  /** A repeated `requestKey` answers with the activity the first call made, so a call with no answer can be sent again. */
  restoreActivity(input: { snapshot: ActivitySnapshot; requestKey?: string }): Promise<ActivityActionResult>;
  /** Stores one section change (runsheet 255) as one version. A repeated `requestKey` stores it once. */
  applySectionChange?(input: SectionChange & { requestKey: string }): Promise<ApplySectionChangeResult>;
  /** Reloads the plan from Rock after a structural change landed. */
  refresh?(): void;
}

/**
 * The row changes Bulk edit makes (issue 351 M2, M6, R1), as the workspace runs them: each wraps one of the
 * WorkspaceActions above, shows the existing failure message when Rock refuses or the call fails, and then
 * reloads the plan. Each resolves null or false when nothing changed, also while another structural write
 * is still running. The grid records every one as a table step (B4).
 */
export interface BulkRowOperations {
  /** Adds an activity after another, or first (null), with the new activity's title and minutes by default. Its id. */
  insertRow(input: { afterItemId: number | null; title?: string; durationMinutes?: number }): Promise<number | null>;
  /**
   * Moves an activity one place up or down. Whether it moved. With `passing` (a step of Undo or Redo) it goes past
   * all of those in one write, and answers 'changed' when Rock's order no longer matches it: nothing was written, and no failure is said.
   */
  moveRow(input: { itemId: number; direction: MoveDirection; passing?: number[] }): Promise<boolean | 'changed'>;
  /** Takes an activity out. What brings it back where it was. */
  deleteRow(input: { itemId: number }): Promise<ActivitySnapshot | null>;
  /** Brings back an activity taken out by deleteRow, under a new id. Its new id. */
  restoreRow(input: { snapshot: ActivitySnapshot }): Promise<number | null>;
  /** Reloads the plan from Rock. */
  refresh(): void;
  /** Whether the plan holds this activity now: a step on one that is gone can no longer be applied. */
  hasRow(itemId: number): boolean;
  /** The activity directly above or below this one now: a move is taken back only while it has not moved again. */
  neighbour(itemId: number, direction: MoveDirection): number | undefined;
  /**
   * False when an activity this visit put in reads differently now: someone else has worked on it, so a step
   * does not take it out.
   */
  untouched?(itemId: number): boolean;
  /**
   * True once Rock has answered that its order is not the one on screen, until the plan reloads: a step then
   * waits, rather than being judged against these rows.
   */
  outdated?(): boolean;
}

/** What the workspace hands the bulk grid it renders. */
export interface BulkControls {
  /** Adds an activity at the end (the grid's Add activity). */
  addActivity: () => void;
  /** A structural write is running. */
  busy: boolean;
  /** View-only people: no tools, no cell menu, no row actions (S3). */
  readOnly: boolean;
  /** The row changes, for editors on a plan with structural actions. */
  rows?: BulkRowOperations;
}
