/**
 * The shapes of a section change (runsheet 255): what applySectionChange takes and answers. Safe to
 * import from the client.
 */
import type { PlanActionFailure, PlanHistoryOutcome, SaveFieldResult } from '@/lib/v3/plan/types';
import type { SectionTiming } from '@/lib/v3/plan/sections';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { DURATION_FIELD_KEY } from '@/lib/v3/plan/types';

/** The only fields a section change writes: an activity's people, notes and song are never touched. */
export const SECTION_CHANGE_FIELDS = [SECTION_FIELD_KEY, DURATION_FIELD_KEY] as const;

export interface SectionFieldChange {
  itemId: number;
  /** `SECTION` or `DURATION`. */
  field: string;
  /** The value the client loaded (from `PlanActivity.fields`); null for an empty field. */
  baseValue: string | null;
  value: string;
}

export interface SectionInsert {
  /** The row the new heading goes above, or null for the end of the runsheet. */
  beforeItemId: number | null;
  title: string;
  section: SectionTiming;
}

export interface SectionRemoval {
  itemId: number;
  title: string;
  /** The set time as Rock stores it, so a value this version does not know compares as it is. */
  section: string;
}

/** One change, saved as one version. Its inverse has the same shape. */
export interface SectionChange {
  fields: SectionFieldChange[];
  insert?: SectionInsert;
  /** Takes out a heading that holds only its title and set time, and only while both still read as given here. */
  remove?: SectionRemoval;
}

export interface ApplySectionChangeInput extends SectionChange {
  channelId: number;
  /** Names the request: sent again, it adds no second heading and no second version. */
  requestKey: string;
}

export type ApplySectionChangeResult =
  | {
      status: 'saved';
      saved: Array<{ itemId: number; field: string; value: string }>;
      insertedItemId: number | null;
      /**
       * What to send, with a new request key, for Undo. Null only when a request sent again finds its
       * heading already removed: what it held is no longer known.
       */
      inverse: SectionChange | null;
      history: PlanHistoryOutcome;
    }
  | Extract<SaveFieldResult, { status: 'conflict' }>
  | PlanActionFailure;
