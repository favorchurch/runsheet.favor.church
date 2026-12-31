/**
 * Apply-to-other-services: the shapes the sheet and the server actions share. Nothing here reads or
 * writes; it is safe to import from the client.
 */

/** The field key of the one store revision recorded in a target before its first write. */
export const APPLY_POINT_FIELD_KEY = 'apply-point';
/**
 * The field key of the second entry an apply logs with each delete. Its value is the revision of the
 * apply-point the delete belongs to; a delete without one was not made by an apply.
 */
export const APPLY_DELETE_FIELD_KEY = 'apply-delete';
/** The most changes one call takes. */
export const MAX_APPLY_CHANGES = 200;

/**
 * One change saved in the source service.
 *
 * `field`: `itemId` is the source activity, `before` and `after` the stored values around the save
 * (a rename is a change to ACTIVITYTITLE). `delete`: `title` and `siblingKey` are those of the deleted
 * activity (`restore.title` and `restore.attributeValues.SIBLINGKEY` of the delete result), and
 * `section` says it was a section heading.
 */
export type ApplyChange =
  | { id: string; kind: 'field'; itemId: number; field: string; before: string; after: string }
  | { id: string; kind: 'delete'; itemId: number; title: string; siblingKey?: string; section?: true };

export interface ApplyTarget {
  channelId: number;
  name: string;
  /** The service time from its name ("4PM"), or '' when the name has none. */
  time: string;
}

/**
 * How one change fits a target. `seen` identifies what was read there (the field's value, a token for a
 * stored person, or a fingerprint of the activity for a delete); it goes back to `applyToTarget`
 * unchanged and is never shown. `current` is the value to show.
 */
export type ApplyFit =
  | { id: string; fit: 'ready' | 'same'; targetItemId: number; seen: string }
  | { id: string; fit: 'replace'; targetItemId: number; seen: string; current: string }
  | { id: string; fit: 'missing' }
  | { id: string; fit: 'refused'; reason: string };

/** A change to write, with the row the sheet showed for it and the `seen` read there. */
export interface ApplySelection {
  id: string;
  targetItemId: number;
  seen: string;
}

export interface ReadApplyTargetInput {
  sourceChannelId: number;
  targetChannelId: number;
  /** Every change listed in the sheet: matching needs all of them. */
  changes: ApplyChange[];
}

export interface ApplyToTargetInput extends ReadApplyTargetInput {
  /** The changes to write. A retry sends the same `changes` and only the ones left here. */
  selected: ApplySelection[];
}

/** `same`: the target already held it. `left`: not applied, with `current` when its value moved. */
export type ApplyOutcome =
  | { id: string; status: 'saved' | 'same' }
  | { id: string; status: 'left'; reason: string; current?: string };

/** `incomplete`: a service could not be read, so it may be missing from `targets`. */
export type ListApplyTargetsResult = { success: true; targets: ApplyTarget[]; incomplete?: true } | { success: false; error: string };
export type ReadApplyTargetResult = { success: true; fits: ApplyFit[] } | { success: false; error: string };
/** `outcomes` has one entry per selected change, in the order given. */
export type ApplyToTargetResult = { success: true; outcomes: ApplyOutcome[] } | { success: false; error: string };
