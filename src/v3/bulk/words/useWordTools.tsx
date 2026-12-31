'use client';

import { LinkIcon } from '@heroicons/react/24/outline';
import type { Editor } from '@tiptap/react';
import { useFormatTools, type FormatTool, type SwatchSide } from '@/v3/editor/BulkFormatBar';

/** The open cell's link field: whether it shows, and the press that opens or shuts it. */
export interface WordLink {
  open: boolean;
  toggle: () => void;
}

/** What the tools for the selected words are called, beside the words and on a phone. */
export const WORD_TOOLS_NAME = 'Format the selected words';

/**
 * The tools for the selected words (issue 671, F and H), in their order: the first ones, which always show, and the rest.
 * The format tools and their pressed state are the Bulk edit bar's own; Attach link is the cell's, as in the header.
 */
export function useWordTools(editor: Editor | null, link: WordLink, swatchSide?: SwatchSide, swatchClear?: number) {
  const { tools, swatches, dismiss, close } = useFormatTools(editor, swatchSide, swatchClear);
  const attach: FormatTool = { label: 'Attach link', pressed: link.open, face: <LinkIcon aria-hidden="true" className="v3-ic" />, run: () => {
    // Shutting the field, the words take the focus back first, with their selection: left until the field has gone,
    // WebKit can put a caret where they were.
    if (link.open) editor?.view.focus();
    link.toggle();
  } };
  return {
    first: [tools.bold, tools.colour, tools.bulletList, tools.orderedList, attach],
    rest: [tools.italic, tools.underline, tools.strike, tools.highlight, tools.left, tools.center, tools.right, tools.clear],
    swatches,
    dismiss,
    close,
  };
}
