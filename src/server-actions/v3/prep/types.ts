/**
 * The shapes of the prep start actions (issue 543, part D), and the change log key a screen reads them
 * by. Every clock here is the runsheet's own, the one its name and plan use: Manila's for Global. A
 * screen that shows another campus's clock converts before it sends.
 */
import type { PlanActionFailure, PlanHistoryOutcome, SaveFieldResult } from '@/lib/v3/plan/types';

/** The change log's field key for a change of prep start. It is the runsheet's own, so its itemId is null. */
export const PREP_START_FIELD_KEY = 'prep-start';

/** What Rock holds as the runsheet's stored start: null when nothing is stored. Sent back as it came. */
export type StoredPrepStart = string | null;

export interface PrepStartState {
  stored: StoredPrepStart;
  /** Where the runsheet starts, in minutes past midnight: the stored clock, else 1 hour before the event. */
  startMinutes: number;
}

export type ReadPrepStartResult =
  | (PrepStartState & { status: 'ready'; eventMinutes: number | null; global: boolean })
  | PlanActionFailure;

export interface SavePrepStartInput {
  channelId: number;
  /** `stored` as the screen read it. */
  baseValue: StoredPrepStart;
  /** "HH:MM", 24 hour, as a time field gives it. */
  start: string;
}

export interface UndoPrepStartInput {
  channelId: number;
  /** `stored` as the change being undone left it. */
  baseValue: StoredPrepStart;
  /** That change's `previous`. */
  restore: StoredPrepStart;
}

export type ChangePrepStartResult =
  | (PrepStartState & { status: 'saved'; previous: StoredPrepStart; history: PlanHistoryOutcome })
  | {
      status: 'conflict';
      /** What was asked for, and what Rock holds instead. Nothing was written over it. */
      mine: PrepStartState;
      theirs: PrepStartState;
      by: Extract<SaveFieldResult, { status: 'conflict' }>['by'];
    }
  | PlanActionFailure;
