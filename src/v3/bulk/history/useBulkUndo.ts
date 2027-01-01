'use client';

import type { Editor } from '@tiptap/react';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { editorHistory } from './editorHistory';
import { historyShortcut, isPageTarget, isTableTarget } from './keys';
import type { HistoryWalk, TableHistory } from './tableHistory';
import type { BulkTools } from './tools';

/** Re-renders when an open editor's own undo or redo stack changes (typing, undo, redo). */
function useEditorHistory(editor: Editor | null | undefined) {
  const read = () => {
    const state = editorHistory(editor);
    return (state.undo ? 1 : 0) + (state.redo ? 2 : 0);
  };
  return useSyncExternalStore(
    (notify) => {
      if (!editor || editor.isDestroyed) return () => undefined;
      editor.on('transaction', notify);
      return () => {
        if (!editor.isDestroyed) editor.off('transaction', notify);
      };
    },
    read,
    () => 0,
  );
}

export interface BulkUndo {
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
}

/**
 * Runsheet 542: the Table's draft. Undo and Redo step through it first and store nothing; with no draft they
 * reach the saved steps of the history, which then join the draft.
 */
export interface DraftSteps {
  canUndo: boolean;
  canRedo: boolean;
  /** No change is in the draft. */
  empty: boolean;
  undo: () => void;
  redo: () => void;
}

export interface UndoKeys {
  /** Timeline: the keys work anywhere outside a text field, not only in the table and the bar. */
  page?: boolean;
  /** Something is open over the page that the page cannot show as a dialog (the editor as a sheet). */
  blocked?: () => boolean;
  draft?: DraftSteps | null;
  /** No step can be taken now, by key or button. It says why itself. */
  refused?: () => boolean;
}

/**
 * The one Undo and Redo of a service, for Bulk edit (B3) and Timeline (issue 307): with a text cell open they take
 * back typing in that cell first, then the history (text, durations, row changes). Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and
 * Ctrl/Cmd+Y do the same (B4) while `enabled`. Each step of the history is told to `report`, so the person knows
 * what was undone, or why nothing was.
 */
export function useBulkUndo(
  history: TableHistory,
  tools: BulkTools | null,
  enabled: boolean,
  report?: (walk: HistoryWalk, way: 'undo' | 'redo') => void,
  keys?: UndoKeys,
): BulkUndo {
  useSyncExternalStore(history.subscribe, history.snapshot, history.snapshot);
  const editorState = useEditorHistory(tools?.editor);
  const toolsRef = useRef(tools);
  toolsRef.current = tools;
  const reportRef = useRef(report);
  reportRef.current = report;
  const historyRef = useRef(history);
  historyRef.current = history;
  const keysRef = useRef(keys);
  keysRef.current = keys;

  const step = useCallback(
    (way: 'undo' | 'redo') => {
      if (keysRef.current?.refused?.()) return;
      const open = toolsRef.current;
      const editor = open?.editor;
      if (editor && !editor.isDestroyed && editorHistory(editor)[way]) {
        const chain = editor.chain().focus();
        (way === 'undo' ? chain.undo() : chain.redo()).run();
        return;
      }
      // A text cell whose editor is not up yet has nothing of its own to take back, and closing it would lose the keys typed so far.
      if (open?.formatting && !editor) return;
      const draft = keysRef.current?.draft;
      const inDraft = Boolean(way === 'undo' ? draft?.canUndo : draft?.canRedo);
      // A draft with nothing left to step stands as it is: a saved step is only reached with no draft.
      if (!inDraft && (draft?.empty === false || !(way === 'undo' ? history.canUndo : history.canRedo))) return;
      // The table step may change the cell that is open: it closes first, its text kept.
      if (open && !open.closeCell()) return;
      if (inDraft) {
        draft![way]();
        return;
      }
      // A walk that ends after another service took over says nothing there.
      // Into a draft the step is only lent: nothing of it is stored yet.
      void history.step(way, Boolean(draft)).then((walk) => historyRef.current === history && reportRef.current?.(walk, way));
    },
    [history],
  );
  const undo = useCallback(() => step('undo'), [step]);
  const redo = useCallback(() => step('redo'), [step]);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      const shortcut = historyShortcut(event);
      const forHistory = keysRef.current?.page ? isPageTarget : isTableTarget;
      if (!shortcut || event.isComposing || keysRef.current?.blocked?.() || !forHistory(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      step(shortcut);
    };
    // Capture: the editor's own keymap and the browser's undo must not run beside it.
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [enabled, step]);

  const draft = keys?.draft;
  const saved = draft?.empty !== false;
  return {
    canUndo: Boolean(draft?.canUndo) || (saved && history.canUndo) || (editorState & 1) !== 0,
    canRedo: Boolean(draft?.canRedo) || (saved && history.canRedo) || (editorState & 2) !== 0,
    undo,
    redo,
  };
}
