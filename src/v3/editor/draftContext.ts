'use client';

import { createContext, type ReactNode } from 'react';
import type { PlanActivity } from '@/lib/v3/plan/types';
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
  /** Opens the section sheet on this heading (runsheet 255). Without it the timing is read-only. */
  timing?: () => void;
  /** Minutes from the runsheet's clock to the viewer's, for a Global runsheet. */
  clockShift?: number;
  onSongPicked: (song: WorkspaceSong) => void;
  set: (field: string, value: string) => void;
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
