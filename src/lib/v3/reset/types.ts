/**
 * Reset to template (runsheet 309): what the server actions take and answer. A reset and a put back are the
 * same kind of operation: the whole runsheet is saved first, then short steps turn it into the wanted one.
 */

/** Change-log field key of a reset or put back. Its revision holds the saved runsheet. */
export const RESET_POINT_FIELD_KEY = 'reset-point';
/** Change-log field key of the notes on how far an operation got: `afterValue` is its revision. Never shown. */
export const RESET_MARK_FIELD_KEY = 'reset-mark';

/** Everything a row needs to be made again, as Rock stores it: no value is normalised. */
export interface RowContent {
  /** The plain item Title. */
  title: string;
  /** Raw attribute values by key. Empty ones are left out. */
  values: Record<string, string>;
  /** Other item fields Rock held, written back as they were. */
  item?: Record<string, string | number>;
}

export interface SavedRow extends RowContent {
  id: number;
  order: number;
}

export interface WantedRow extends RowContent {
  order: number;
  /** The row that already stands for this one, which keeps its id. Null: it has to be made. */
  liveId: number | null;
  /** The activity it is a copy of when it is made again; null for a template's row. */
  was: number | null;
}

/** The snapshot stored with an operation's revision. Named `activities` so version history never sends it to a browser. */
export interface ResetRecord {
  kind: 'reset' | 'put-back';
  template: { id: number; name: string };
  /** The revision whose saved runsheet a put back brings back; null for a reset. */
  of: number | null;
  /** The whole runsheet right before the operation, in order. */
  activities: SavedRow[];
  /** The whole runsheet the operation makes, in order. */
  wanted: WantedRow[];
}

export interface ResetFacts {
  status: 'ready';
  activityCount: number;
  template: { id: number; name: string; activityCount: number; updatedAt: string | null };
  /** What the runsheet and the template held when they were read. Sent back with the start. */
  seen: string;
  editing: EditingNow | null;
  /** The first activity that could not be put back exactly, so the reset would be refused. */
  blocked: BlockedRow | null;
}

export interface EditingNow {
  name: string;
  activity: string | null;
}

export interface BlockedRow {
  activity: string;
  reason: string;
}

export type ResetFailure = { status: 'failed'; reason: 'unauthorized' | 'invalid' | 'not-found' | 'unavailable'; error: string };

export type ReadResetResult = ResetFacts | { status: 'none' } | ResetFailure;

/** Every answer but `started` means nothing was changed. */
export type StartResetResult =
  | { status: 'started'; revision: number }
  | { status: 'none' }
  | { status: 'changed'; facts: ResetFacts }
  | ({ status: 'editing' } & EditingNow)
  /** Another reset or put back is under way. */
  | { status: 'busy'; by: string | null }
  | ({ status: 'refused' } & BlockedRow)
  /** The runsheet could not be saved first. */
  | { status: 'not-saved'; error: string }
  | ResetFailure;

export type StepResetResult =
  | { status: 'working'; done: number; total: number }
  | { status: 'done' }
  /** A put back that ended with these activities not as they were saved. */
  | { status: 'differs'; activities: string[] }
  | {
      status: 'stopped';
      /** `edited`: `activity` was changed since it was saved. `replaced`: a later reset or put back took over. */
      reason: 'rock' | 'edited' | 'busy' | 'replaced';
      activity?: string;
      /** False when nothing was written: the operation is given up, and trying again starts a new one. */
      changed: boolean;
      error: string;
    }
  | ResetFailure;

export interface ChangeSince {
  kind: 'added' | 'changed' | 'removed';
  activity: string;
}

export interface PutBackPreview {
  status: 'ready';
  /** How many activities come back, and how many there now go. */
  back: number;
  go: number;
  /** What was done to the runsheet since the reset, which the put back undoes. */
  changes: ChangeSince[];
  /** Activities were moved since. */
  moved: boolean;
  editing: EditingNow | null;
  seen: string;
}

export type PreviewPutBackResult = PutBackPreview | ResetFailure;

export type StartPutBackResult =
  | { status: 'started'; revision: number }
  | { status: 'changed'; preview: PutBackPreview }
  | { status: 'busy'; by: string | null }
  | { status: 'not-saved'; error: string }
  | ResetFailure;

export type ReadOpenResetResult =
  | { status: 'none' }
  | {
      status: 'open';
      revision: number;
      kind: ResetRecord['kind'];
      template: string;
      by: string;
      at: string;
      /** Someone's step is running right now, so this is not a stopped one. */
      running: boolean;
      done: number;
      total: number;
      /** The revision to put back, for either kind. */
      putBack: number;
    }
  | ResetFailure;
