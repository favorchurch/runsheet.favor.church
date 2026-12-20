import type { Editor } from '@tiptap/react';

type EditorNode = Editor['state']['doc'];

/** What each open cell's editor held once it had tidied its content: typing is what comes after it. */
const SETTLED = new WeakMap<Editor, EditorNode>();

/**
 * Marks the moment a cell's editor comes up. The editor tidies its content as it mounts and keeps that as an
 * undo step of its own: not typing, so Undo must not take it back. This is the content to compare with.
 */
export function markEditorOpened(editor: Editor): void {
  // After the tidying, which comes in the same turn as the editor does.
  window.setTimeout(() => {
    if (!editor.isDestroyed && !SETTLED.has(editor)) SETTLED.set(editor, editor.state.doc);
  }, 0);
}

/** Whether the open cell's editor has typing to take back, or to put back. */
export function editorHistory(editor: Editor | null | undefined): { undo: boolean; redo: boolean } {
  if (!editor || editor.isDestroyed) return { undo: false, redo: false };
  const settled = SETTLED.get(editor);
  return { undo: settled !== undefined && !editor.state.doc.eq(settled) && editor.can().undo(), redo: editor.can().redo() };
}
