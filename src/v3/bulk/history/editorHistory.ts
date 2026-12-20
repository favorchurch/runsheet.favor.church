import type { Editor } from '@tiptap/react';

/** What each open cell's editor held when it came up, as a key: typing is what makes it differ. */
const OPENED = new WeakMap<Editor, string>();

/** A document as a key, without the empty paragraph the editor keeps after the last block (it adds one as it mounts). */
function docKey(editor: Editor): string {
  const content = [...((editor.state.doc.toJSON() as { content?: Array<{ type: string; content?: unknown[] }> }).content ?? [])];
  while (content.length > 1 && content[content.length - 1].type === 'paragraph' && !content[content.length - 1].content?.length) content.pop();
  return JSON.stringify(content);
}

/**
 * Marks the moment a cell's editor comes up, before any key is typed into it. The editor tidies its content as it
 * mounts and keeps that as an undo step of its own: not typing, so Undo must not take it back.
 */
export function markEditorOpened(editor: Editor): void {
  if (!editor.isDestroyed && !OPENED.has(editor)) OPENED.set(editor, docKey(editor));
}

/** Whether the open cell's editor has typing to take back, or to put back. */
export function editorHistory(editor: Editor | null | undefined): { undo: boolean; redo: boolean } {
  if (!editor || editor.isDestroyed) return { undo: false, redo: false };
  const opened = OPENED.get(editor);
  return { undo: opened !== undefined && docKey(editor) !== opened && editor.can().undo(), redo: editor.can().redo() };
}
