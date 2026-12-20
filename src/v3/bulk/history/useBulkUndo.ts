'use client';

import type { Editor } from '@tiptap/react';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { editorHistory } from './editorHistory';
import { historyShortcut, isTableTarget } from './keys';
import type { HistoryOutcome, TableHistory } from './tableHistory';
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
 * The one Undo and Redo of Bulk edit (B3): with a text cell open they take back typing in that cell first, then
 * table changes (text, durations, row changes). Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y do the same
 * (B4) while `enabled` and while focus is in the table or the workspace bar. A step that did nothing is
 * told to `onMiss`, so the person is not left wondering why nothing happened.
 */
export function useBulkUndo(history: TableHistory, tools: BulkTools | null, enabled: boolean, onMiss?: (outcome: 'gone' | 'later') => void): BulkUndo {
  useSyncExternalStore(history.subscribe, history.snapshot, history.snapshot);
  const editorState = useEditorHistory(tools?.editor);
  const toolsRef = useRef(tools);
  toolsRef.current = tools;
  const missRef = useRef(onMiss);
  missRef.current = onMiss;

  const step = useCallback(
    (way: 'undo' | 'redo') => {
      const open = toolsRef.current;
      const editor = open?.editor;
      if (editor && !editor.isDestroyed && editorHistory(editor)[way]) {
        const chain = editor.chain().focus();
        (way === 'undo' ? chain.undo() : chain.redo()).run();
        return;
      }
      // A text cell whose editor is not up yet has nothing of its own to take back, and closing it would lose the keys typed so far.
      if (open?.formatting && !editor) return;
      if (!(way === 'undo' ? history.canUndo : history.canRedo)) return;
      // The table step may change the cell that is open: it closes first, its text kept.
      if (open && !open.closeCell()) return;
      void (way === 'undo' ? history.undo() : history.redo()).then((outcome: HistoryOutcome) => {
        if (outcome === 'gone' || outcome === 'later') missRef.current?.(outcome);
      });
    },
    [history],
  );
  const undo = useCallback(() => step('undo'), [step]);
  const redo = useCallback(() => step('redo'), [step]);

  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      const shortcut = historyShortcut(event);
      if (!shortcut || event.isComposing || !isTableTarget(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      step(shortcut);
    };
    // Capture: the editor's own keymap and the browser's undo must not run beside it.
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [enabled, step]);

  return {
    canUndo: history.canUndo || (editorState & 1) !== 0,
    canRedo: history.canRedo || (editorState & 2) !== 0,
    undo,
    redo,
  };
}
