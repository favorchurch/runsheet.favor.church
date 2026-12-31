'use client';

import type { Editor } from '@tiptap/react';
import { useEffect, useState } from 'react';
import { SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';

/** Focus here leaves the words selected: the format bars, their swatches and the cell's link field. */
const HOLDS = '[' + SHARED_BAR_ATTR + '], .v3-bk-link';

/** True while words of this editor are selected and the mouse is not still dragging over them. */
export function useSelectedWords(editor: Editor | null): boolean {
  const [selected, setSelected] = useState(false);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    let dragging = false;
    let timer = 0;
    let frame = 0;
    const read = () => {
      if (editor.isDestroyed) return setSelected(false);
      const { from, to, empty } = editor.state.selection;
      const at = document.activeElement;
      const held = at !== null && (editor.view.dom.contains(at) || at.closest(HOLDS) !== null);
      setSelected(!dragging && !empty && held && editor.state.doc.textBetween(from, to, ' ').trim() !== '');
    };
    // Focus on its way somewhere else is nowhere for a moment: read once it has arrived.
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(read, 0);
    };
    const onTransaction = ({ transaction }: { transaction: { getMeta: (key: string) => unknown } }) => {
      if (transaction.getMeta('blur')) later();
      else read();
    };
    const onDown = (event: MouseEvent) => {
      if (event.button !== 0 || editor.isDestroyed || !editor.view.dom.contains(event.target as Node)) return;
      dragging = true;
      read();
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      later();
    };
    // A drag of the words themselves, and a menu opened mid-press, end without a mouseup.
    const ends = ['mouseup', 'dragend', 'contextmenu'] as const;
    // Focus dropped from the bar to nowhere comes with no focusin and no editor transaction. A frame later, an editor
    // command that is bringing the focus back (from a swatch or the link field that has gone) has done so.
    const onOut = (event: FocusEvent) => {
      if (event.relatedTarget) return;
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(read);
    };
    read();
    editor.on('transaction', onTransaction);
    document.addEventListener('focusin', read);
    document.addEventListener('focusout', onOut);
    document.addEventListener('mousedown', onDown, true);
    for (const type of ends) document.addEventListener(type, onUp, true);
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      editor.off('transaction', onTransaction);
      document.removeEventListener('focusin', read);
      document.removeEventListener('focusout', onOut);
      document.removeEventListener('mousedown', onDown, true);
      for (const type of ends) document.removeEventListener(type, onUp, true);
      setSelected(false);
    };
  }, [editor]);
  return selected && editor !== null && !editor.isDestroyed;
}
