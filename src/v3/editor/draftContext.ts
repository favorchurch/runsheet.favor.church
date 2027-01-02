'use client';

import { createContext, type ReactNode } from 'react';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { OtherServiceKeyResult, OtherServiceKeyTarget } from '@/v3/songs/key';
import type { WorkspaceSong } from '@/v3/workspace/types';

/**
 * The activity editor over a draft (runsheet 542, D2): what it shows and where its changes go. The workspace
 * provides it around the editor whichever host drew it, and the editor shows only over one.
 */
export interface EditorDraft {
  /** A new activity: not on the server until Save, and no "Changed" tags. */
  isNew: boolean;
  /** Every row as it would be after Save, for the line under Duration. */
  rows: readonly PlanActivity[];
  songs: readonly WorkspaceSong[];
  onSongPicked: (song: WorkspaceSong) => void;
  set: (field: string, value: string) => void;
  /** Several field edits recorded as one Undo step (e.g. moving a key out of the title into SONGKEYS). */
  setMany?: (writes: ReadonlyArray<[field: string, value: string]>) => void;
  /** True when the runsheet has the SONGKEYS field and the key control may be shown. */
  songKeysEnabled?: boolean;
  /** Marks a key as just set in this visit so sibling service offers load and show (K2). */
  onKeySet?: (songItemId: number | null, nextKeys: string) => void;
  /** Other same-day services that hold the same song and support SONGKEYS (only after a key is set). */
  otherServiceKeyTargets?: (songItemId: number, itemId: number, currentKeys?: string) => readonly OtherServiceKeyTarget[];
  /** Applies the key to another service through that service's own saveDraft, access check, and lock. */
  applyKeyToOtherService?: (target: OtherServiceKeyTarget, keys: string) => Promise<OtherServiceKeyResult>;
  changed: (field: string) => boolean;
  notSaved: (field: string) => boolean;
  /** The draft's value of a field that would be refused, as typed. */
  invalid: (field: string) => string | undefined;
  /** Someone else saved this field too: both values and a pick, else null. */
  conflict: (field: string, label: string) => ReactNode;
  dirty: boolean;
  saving: boolean;
  /** False until the device copy has been read: nothing can be typed before that. */
  ready: boolean;
  offline: boolean;
  /** The device holds the draft, so it outlives this page. */
  kept: boolean;
  /** The note after a Save that did not fully work. */
  failure: ReactNode;
  /** That Save came from a tab older than the app: trying again cannot work. */
  outdated?: boolean;
  /** A pick is waiting on a field: Save goes to it and sends nothing. */
  blocked: boolean;
  /** Set when something needs Review first: Save opens it. */
  review: (() => void) | null;
  /** True: stored, and the editor may close. */
  save: () => Promise<boolean>;
  /** Cancel: drops the activity's changes and offers Undo. */
  cancel: () => void;
  /** X, Escape and the scrim: runs `close` at once when nothing is unsaved, else asks first. */
  ask: (close: () => void) => void;
}

export const EditorDraftContext = createContext<EditorDraft | null>(null);
