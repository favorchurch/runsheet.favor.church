import type { ChangePrepStartResult, ReadPrepStartResult, SavePrepStartInput, StoredPrepStart, UndoPrepStartInput } from '@/server-actions/v3/prep/types';

/** The prep start actions of one runsheet. */
export interface PrepClient {
  read(): Promise<ReadPrepStartResult>;
  save(input: Omit<SavePrepStartInput, 'channelId'>): Promise<ChangePrepStartResult>;
  undo(input: Omit<UndoPrepStartInput, 'channelId'>): Promise<ChangePrepStartResult>;
}

/**
 * What is said where Rock may hold the change: no answer came, or Rock took it and could not read it back. It is
 * never called not saved then.
 */
export const MAY_BE_SAVED = 'The prep start may have been saved. Try again to check.';
/** The same on a tab older than the app, where trying again cannot work. */
export const MAY_BE_SAVED_RELOAD = 'The prep start may have been saved. Reload the page first.';
/** The server action says the second case in words alone. */
export const isUnconfirmed = (error: string) => /\bmay have been saved\b/.test(error);

/** What someone else saved meanwhile. */
export interface PrepClash {
  /** Their name, or null when it is not known. */
  by: string | null;
  start: number;
  /** As Rock holds it, where that was read. */
  stored?: StoredPrepStart;
}

/** What the sheet opens with, over what the runsheet has. */
export interface PrepSheetStart {
  typed?: string;
  clash?: PrepClash;
  /** Fixtures: a state to stand still in. */
  pose?: 'saving' | 'failed' | 'asking';
}

/** What the route (or a fixture) gives the workspace so that it can show and change the prep start. */
export interface PrepHost {
  event: number | null;
  dateKey: string | null;
  /** Without it the line is plain text for everyone. */
  client?: PrepClient;
  /** Whose typed time the device keeps. Without it, it is not kept. */
  personId?: number;
  /** Rock holds this start now, on the runsheet's own clock: the plan on screen moves to it. */
  onStart?: (start: number) => void;
  /** Fixtures: the sheet open from the start. */
  initial?: PrepSheetStart;
}
