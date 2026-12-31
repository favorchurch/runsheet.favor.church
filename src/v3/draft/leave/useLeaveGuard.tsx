'use client';

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { NoOverlayEntry } from '@/v3/ui/overlayHistory';
import { askScreen, askToLeave, discardAndLeave, getPending, keepEditing, nothingLeft, register, saveAndLeave, screenChanged, subscribe, type LeaveScreen } from './guard';

/** The open question, for the screen's dialog. */
export interface LeaveQuestion {
  /** Save or Discard is running. */
  saving: boolean;
  keepEditing: () => void;
  discard: () => void;
  save: () => void;
}

export interface LeaveGuardOptions {
  /** There are unsaved changes. */
  dirty: boolean;
  /** Stores the changes. Resolves false (or rejects) when they were not stored: the person then stays. */
  save: () => Promise<boolean>;
  /** Drops the changes. After save or discard, `dirty` is false. */
  discard: () => void | Promise<void>;
  /** True for an address where these changes wait unlost, so going there asks nothing. */
  keeps?: (href: string) => boolean;
  /** The dialog for an open question. Its Back answers Keep editing, so it takes no history entry. */
  dialog: (question: LeaveQuestion) => ReactNode;
}

export interface LeaveGuard {
  /** Put the screen's own ways out through this: it runs `action` at once when nothing is unsaved. */
  ask: (action: () => void) => void;
  /** Asks about this screen only: for a way out that closes it and nothing under it. */
  askOwn: (action: () => void) => void;
  /** Render this: the dialog while a question is open. */
  dialog: ReactNode;
}

/**
 * Call it where the unsaved changes live, above anything a change of view unmounts: a screen that is gone
 * cannot be asked for.
 */
export function useLeaveGuard(options: LeaveGuardOptions): LeaveGuard {
  const latest = useRef(options);
  latest.current = options;
  const [screen] = useState<LeaveScreen>(() => ({
    dirty: () => latest.current.dirty,
    save: () => latest.current.save(),
    discard: () => latest.current.discard(),
    released: false,
    keeps: (href) => latest.current.keeps?.(href) ?? false,
  }));

  useLayoutEffect(() => register(screen), [screen]);
  const { dirty } = options;
  useEffect(() => {
    if (dirty) screen.released = false;
    screenChanged();
    if (!dirty) nothingLeft(screen);
  }, [dirty, screen]);

  const pending = useSyncExternalStore(subscribe, getPending, () => null);
  let dialog: ReactNode = null;
  if (pending?.screen === screen) {
    const { id, running } = pending;
    const question: LeaveQuestion = {
      saving: running !== null,
      keepEditing,
      discard: () => void discardAndLeave(id),
      save: () => void saveAndLeave(id),
    };
    // Last in the app's root, so it lies over a sheet that is already open (the Account sheet at sign out).
    dialog = createPortal(<NoOverlayEntry.Provider value>{options.dialog(question)}</NoOverlayEntry.Provider>, document.querySelector('.v3') ?? document.body);
  }

  return { ask: askToLeave, askOwn: (action) => askScreen(screen, action), dialog };
}
