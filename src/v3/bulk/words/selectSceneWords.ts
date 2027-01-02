import type { Editor } from '@tiptap/react';

/**
 * Selects the first `chars` characters of the open cell for a picture scene, through the cell's editor. A range put on the
 * page instead can be lost: 20ms after it takes the focus the editor draws its own caret again, over what it has not
 * read yet. False where the cell holds no text.
 */
export function selectSceneWords(box: HTMLElement, chars: number): boolean {
  const { editor } = box as HTMLElement & { editor?: Editor };
  const text = document.createTreeWalker(box, NodeFilter.SHOW_TEXT).nextNode();
  if (!editor || !text) return false;
  const from = editor.view.posAtDOM(text, 0);
  editor.commands.setTextSelection({ from, to: from + chars });
  return true;
}
