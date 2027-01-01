/**
 * The one Save of a runsheet draft (runsheet 542): what saveDraft takes and answers. Safe to import
 * from the client.
 */
import type { ActivitySnapshot, LastEditor, PlanActionFailure, PlanFieldKind, PlanHistoryOutcome } from '@/lib/v3/plan/types';
import type { SectionFieldChange, SectionInsert } from '@/lib/v3/sections/change/types';

export const MAX_DRAFT_FIELDS = 1000;
export const MAX_DRAFT_NEW_ROWS = 100;
export const MAX_DRAFT_MOVES = 200;
export const MAX_DRAFT_DELETES = 200;
export const MAX_DRAFT_GROUPS = 20;
/** No runsheet is read past this many rows. */
export const MAX_DRAFT_ORDER = 5000;
/** saveKey, clientId and groupId: letters, digits, `-` and `_`. Together they fit Rock's 100-character ForeignKey. */
export const DRAFT_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

/** A stored row by id, or a row this request makes: a new row's clientId, or the groupId of its new heading. */
export type DraftRowRef = number | string;

export interface DraftFieldChange {
  itemId: number;
  field: string;
  /** The value it was typed over (from `PlanActivity.fields`); null for an empty field. */
  baseValue: string | null;
  value: string;
  /** An older value put back, as saveField's `restoring`. */
  restoring?: boolean;
  /** Song this key was set for, when supplied. */
  songItemId?: number | null;
  /**
   * Raised when the person sets this cell again after an answer said it was stored: that is a new
   * change, checked and written. A resend keeps the number, and what it stored counts as done.
   */
  edit?: number;
}

/** A new activity, or with `attributeValues.SECTION` a new heading. It is created with all of its content. */
export interface DraftNewRow {
  clientId: string;
  /** The row directly above it in the draft, or null at the top. */
  afterItemId: DraftRowRef | null;
  title: string;
  durationMinutes: number;
  /** 0: music with no song picked. */
  songItemId?: number | null;
  attributeValues?: Record<string, string>;
}

/** Where an existing row ends up: the row directly above it in the draft, or null at the top. */
export interface DraftMove {
  itemId: number;
  afterItemId: DraftRowRef | null;
  /** As `DraftFieldChange.edit`, for this row's place. */
  edit?: number;
}

/** A row as the draft loaded it, so a row someone else has changed since is not deleted unseen. */
export interface DraftRowBase {
  itemId: number;
  /** `PlanActivity.fields` as loaded. */
  baseFields: Record<string, string>;
}

/** A section change (runsheet 255) inside a Save: stored whole or put back. Shaped like SectionChange. */
export interface DraftSectionGroup {
  groupId: string;
  fields: Array<Omit<SectionFieldChange, 'itemId'> & { itemId: DraftRowRef }>;
  insert?: Omit<SectionInsert, 'beforeItemId'> & {
    /** The row the new heading is made above, or null for the end. */
    beforeItemId: DraftRowRef | null;
    /** The row directly above the heading in the draft, or null at the top: where it ends up. */
    afterItemId: DraftRowRef | null;
  };
  remove?: DraftRowBase;
}

export interface SaveDraftInput {
  channelId: number;
  /**
   * Names this draft. Send the same key again for Try again, or when no answer came, and keep it
   * until every item is stored: rows it already made are found by it, so nothing is made twice.
   */
  saveKey: string;
  /** The activity ids in the order the draft was made over. */
  baseOrder: number[];
  fields: DraftFieldChange[];
  newRows: DraftNewRow[];
  groups: DraftSectionGroup[];
  moves: DraftMove[];
  deletes: DraftRowBase[];
}

export type DraftTarget =
  | { kind: 'field'; itemId: number; field: string }
  | { kind: 'row'; clientId: string }
  | { kind: 'group'; groupId: string }
  | { kind: 'move'; itemId: number }
  | { kind: 'delete'; itemId: number };

/** `not-confirmed`: a section group that failed and that Rock would not take back either. */
export type DraftItemState = 'stored' | 'not-stored' | 'not-confirmed' | 'review';

export interface DraftItemResult {
  target: DraftTarget;
  state: DraftItemState;
  error?: string;
}

/**
 * Someone else's saved change that this draft also changes. The picks go back as a new request: keep
 * mine by taking theirs as the base (or the current order as `baseOrder`), use theirs by leaving the
 * item out. A row deleted by another is kept by sending it as a new row.
 */
export type DraftConflict = { target: DraftTarget; itemId: number; by: LastEditor | null } & (
  | {
      /** One cell. For a new row an earlier send already made, `itemId` is that row, now a stored one. */
      kind: 'value';
      field: string;
      yours: string;
      theirs: string;
    }
  /** Changed or moved here, deleted by another. */
  | { kind: 'deleted' }
  /** Deleted here, changed by another. */
  | { kind: 'changed'; changes: Array<{ field: string; base: string; theirs: string }> }
  | { kind: 'moved'; yoursAfterItemId: DraftRowRef | null; theirsAfterItemId: number | null }
);

/** What this Save stored, as the "Apply to the day's other services" list takes it. */
export type DraftApplyChange =
  | { kind: 'field'; itemId: number; field: string; fieldKind: PlanFieldKind; before: string; after: string; title: string }
  | { kind: 'made'; itemId: number }
  | { kind: 'deleted'; itemId: number; title: string; restore: ActivitySnapshot };

export type SaveDraftResult =
  | {
      /** `review`: conflicts, and nothing was written. `partial`: some items are not stored. */
      status: 'saved' | 'partial' | 'review';
      items: DraftItemResult[];
      conflicts: DraftConflict[];
      /**
       * Real ids by clientId (and by groupId for a new heading) of the rows stored whole: send further
       * changes to one by that id, also while its item is not stored (not yet in its place). A new row
       * not listed is sent again as a new row. A `review` lists every row an earlier send made.
       */
      newIds: Record<string, number>;
      changes: DraftApplyChange[];
      history: PlanHistoryOutcome;
    }
  /** Nothing was written. `target` names the item that was refused. */
  | (PlanActionFailure & { target?: DraftTarget });
