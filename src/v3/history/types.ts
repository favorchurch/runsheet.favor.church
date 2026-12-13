import type { SaveFieldInput, SaveFieldResult } from '@/lib/v3/plan/types';
import type { V3GetChangeLogResult } from '@/lib/v3/store/types';

/** Reads and writes version history uses: the route binds the server actions, fixtures fake them. */
export interface HistoryClient {
  /** Every saved change on the runsheet, newest first (`v3GetChangeLog`). */
  listChanges(channelId: number): Promise<V3GetChangeLogResult>;
  /** One field write with concurrency check; a restore is made of these (`saveField`). */
  saveField(input: SaveFieldInput): Promise<SaveFieldResult>;
}
