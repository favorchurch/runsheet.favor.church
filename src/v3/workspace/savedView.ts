import { createContext, type ReactNode } from 'react';
import type { TeamViewId } from './model';
import type { ReadingAnchor } from './readingPosition';

/**
 * Issue 624: what makes a workspace the saved copy of a runsheet rather than a fresh read of it. The
 * caller gives such a workspace a plan it cannot edit and no action at all; these are only its marks.
 */
export interface SavedCopyMarks {
  /** The header's chip, in place of the save state: the copy's time and a spinner. */
  chip: ReactNode;
  /** The line saying what is being done, in the second header bar and floating above the round buttons. */
  note: (place: 'bar' | 'float') => ReactNode;
  /** The person may edit this runsheet: under 900 the second header bar is theirs from the first frame. */
  editor: boolean;
  /** A preacher notes section was shown when the copy was made. The notes are not in it. */
  notesSectionShown: boolean;
  /** The fresh read did not answer and is not being tried: the notes are not on their way. */
  notesFailed: boolean;
  /** A Global runsheet, which the header marks even when no viewer clock comes with the copy. */
  global: boolean;
}

/** What the person had open and where they were reading, handed from the saved copy to the fresh one. */
export interface CarriedView {
  channelId: number;
  expanded: number[];
  disclosures: Array<'roles' | 'notes'>;
  view: TeamViewId;
  /** Set only for someone who has scrolled: at the top they stay at the top. */
  anchor: ReadingAnchor | null;
  /** The activity whose row had focus. */
  focus?: number;
}

export interface Carry {
  /** Reads the saved workspace on screen. */
  read: (() => CarriedView) | null;
  /** What it read, waiting for the fresh workspace to mount. */
  taken: CarriedView | null;
}

export const CarryContext = createContext<Carry | null>(null);

/**
 * True while a workspace is mounted out of sight behind the saved copy, to be started again once the copy
 * goes: it asks the server for nothing in the background (no presence, no service list, no live scope).
 */
export const HeldContext = createContext(false);
