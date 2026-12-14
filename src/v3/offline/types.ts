import type { MoveDirection, ServicePlan } from '@/lib/v3/plan/types';
import type { WorkspaceSong } from '@/v3/workspace/types';

/** Who the device is holding data for. Cached plans and offline changes belong to one person. */
export interface OfflineIdentity {
  /** Rock person id of the signed-in person. */
  personId: number;
  /** Campus the runsheet belongs to, e.g. "MNL" or "Manila". Part of every cache key. */
  campus: string;
}

/** A plan as it may be kept on the device: never restricted preacher notes. */
export type CachedServicePlan = Omit<ServicePlan, 'preacherNotes'>;

/** The last confirmed plan of one runsheet, for reading offline (SPEC "Offline and reconciliation"). */
export interface CachedPlan {
  personId: number;
  campus: string;
  channelId: number;
  plan: CachedServicePlan;
  title: string;
  time?: string;
  sub: string;
  songs: Record<number, WorkspaceSong[]>;
  /** When the server last confirmed this plan (the plan's loadedAt). */
  confirmedAt: string;
}

/** One field typed while offline: the value the server held when it was typed, and the new value. */
export interface DraftField {
  opId: string;
  key: string;
  itemId: number;
  /** Canonical Rock attribute key. */
  field: string;
  base: string | null;
  value: string;
}

/** One Move up or Move down made while offline, with the activity that was directly above it. */
export interface DraftMove {
  opId: string;
  itemId: number;
  direction: MoveDirection;
  baseAfterItemId: number | null;
}

export type ConflictChoice = 'mine' | 'theirs';

export interface ConflictBy {
  name: string;
  /** ISO time of their change, when known. */
  at?: string;
}

interface ConflictCardBase {
  id: string;
  itemId: number;
  /** Plain-text activity title. */
  title: string;
  by?: ConflictBy;
}

/** Someone else changed the field this person changed offline. */
export interface FieldConflictCard extends ConflictCardBase {
  kind: 'field';
  field: string;
  fieldLabel: string;
  mine: string;
  theirs: string;
}

/** What is needed to bring a deleted activity back, kept on the card since the plan moves on. */
export interface RestoreData {
  title: string;
  durationMinutes: number;
  songItemId: number | null;
  attributeValues: Record<string, string>;
  /** Zero-based position it had. */
  position: number;
  /** The activities above it, nearest first. */
  afterIds: number[];
}

/** This person changed an activity offline that someone else deleted. */
export interface DeletedConflictCard extends ConflictCardBase {
  kind: 'deleted';
  /** The changes made offline, as label and stored value. */
  changes: Array<{ field: string; label: string; value: string }>;
  durationMinutes: number;
  restore: RestoreData;
}

/** This person and someone else both moved an activity. */
export interface MovedConflictCard extends ConflictCardBase {
  kind: 'moved';
  /** The activities above it in this person's order, nearest first (empty: it was first). */
  afterIds: number[];
  mineOrder: string[];
  theirsOrder: string[];
}

export type ConflictCard = FieldConflictCard | DeletedConflictCard | MovedConflictCard;

export interface OfflineReview {
  /** How many of this person's changes synced without touching anyone else's work. */
  synced: number;
  /** Changes by others since the plan was last confirmed on this device. */
  others: number;
  othersBy: string[];
  cards: ConflictCard[];
  decisions: Record<string, ConflictChoice>;
  /** Cards whose "mine" side already reached Rock (a restored activity), so Try again skips them. */
  applied: string[];
  /**
   * Cards whose restore was sent without an answer recorded yet. Rock may hold the activity, so the
   * card stays "mine": sending it again finds that row by its op marker instead of adding another.
   */
  restoring?: string[];
  /** Activities brought back so far, deleted id to the new id, so a move can still sit after them on Try again. */
  restoredIds?: Record<string, number>;
}

/**
 * Where the offline changes stand.
 * local: made offline, not sent yet. review: sent; some wait for a decision. failed: sending or
 * applying decisions did not work, nothing lost. access: edit access changed, nothing was sent.
 */
export type DraftStatus = 'local' | 'review' | 'failed' | 'access';

/** Every change made to one runsheet on this device and not yet synced. */
export interface OfflineDraft {
  version: 1;
  personId: number;
  campus: string;
  channelId: number;
  /** The plan the changes were made against, as last confirmed. */
  base: CachedServicePlan;
  fields: DraftField[];
  moves: DraftMove[];
  status: DraftStatus;
  review?: OfflineReview;
  /** Which step failed: the first sync after reconnecting, or applying decisions. */
  failedStage?: 'sync' | 'apply';
  updatedAt: string;
}
