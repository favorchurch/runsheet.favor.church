import type { SaveFieldInput, SaveFieldResult } from '@/lib/v3/plan/types';
import type { V3GetChangeLogResult } from '@/lib/v3/store/types';

/** The activities an apply deleted, as restoring a version sees them. Ids only. */
export interface AppliedDeletes {
  /** Old ids of the activities the restore recreates. */
  comingBack: number[];
  /** Old id -> new id of those an earlier restore already recreated. */
  back: Record<number, number>;
}

export type PreviewAppliedDeletesResult = ({ success: true } & AppliedDeletes) | { success: false; error: string };

export type RestoreAppliedDeletesResult =
  | {
      success: true;
      /** How many activities are back. */
      restored: number;
      /** Their titles, in the order they were recreated. */
      came: string[];
      failed: Array<{ title: string; error: string }>;
    }
  | { success: false; error: string };

/** Reads and writes version history uses: the route binds the server actions, fixtures fake them. */
export interface HistoryClient {
  /** Every saved change on the runsheet, newest first (`v3GetChangeLog`). */
  listChanges(channelId: number): Promise<V3GetChangeLogResult>;
  /** One field write with concurrency check; a restore is made of these (`saveField`). */
  saveField(input: SaveFieldInput): Promise<SaveFieldResult>;
  /** What restoring `revision` would recreate. A client without it recreates nothing. */
  previewAppliedDeletes?(channelId: number, revision: number): Promise<PreviewAppliedDeletesResult>;
  /** Recreates what an apply deleted after `revision`. Sending it again makes no second copy. */
  restoreAppliedDeletes?(channelId: number, revision: number): Promise<RestoreAppliedDeletesResult>;
}
