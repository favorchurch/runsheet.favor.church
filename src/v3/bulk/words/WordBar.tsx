'use client';

import { EllipsisHorizontalIcon } from '@heroicons/react/24/outline';
import type { Editor } from '@tiptap/react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { FormatToolButton, SHARED_BAR_ATTR } from '@/v3/editor/BulkFormatBar';
import { placeWordBar, wordRoom, type Box, type WordPlace } from './placeWordBar';
import { useSelectedWords } from './useSelectedWords';
import { useWordTools, WORD_TOOLS_NAME, type WordLink } from './useWordTools';

interface WordBarProps {
  /** The open text cell's editor; null where there is no small bar (no text cell open, or a touch keyboard). */
  editor: Editor | null;
  wrapRef: RefObject<HTMLDivElement | null>;
  /** Where the table's room ends at the bottom. */
  edge: (wrap: HTMLElement) => number;
  link: WordLink;
}

/** The small formatting bar beside the selected words (issue 671, F), for a mouse and a hardware keyboard. */
export function WordBar({ editor, wrapRef, edge, link }: WordBarProps) {
  const selected = useSelectedWords(editor);
  // Fetched with the grid, well before any words are selected.
  useEffect(() => {
    import('./styles').catch(() => undefined);
  }, []);
  const wrap = wrapRef.current;
  if (!selected || !editor || !wrap) return null;
  return createPortal(<Bar editor={editor} wrap={wrap} edge={edge} link={link} />, wrap.closest<HTMLElement>('.v3') ?? document.body);
}

/** The box around the selected words, all their lines. Null where ranges are not measured (a test without layout). */
function wordsBox(editor: Editor): Box | null {
  const { from, to } = editor.state.selection;
  const start = editor.view.domAtPos(from);
  const end = editor.view.domAtPos(to);
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return range.getBoundingClientRect?.() ?? null;
}

const STEPS: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

function Bar({ editor, wrap, edge, link }: { editor: Editor; wrap: HTMLElement; edge: WordBarProps['edge']; link: WordLink }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<WordPlace | null>(null);
  const [more, setMore] = useState(false);
  /** The words as last read: swatches with no room beside the bar go to their other side. */
  const chosen = useRef<Box | null>(null);
  const clear = place?.under ? chosen.current?.top : chosen.current?.bottom;
  const { first, rest, swatches, dismiss, close } = useWordTools(editor, link, { side: place?.under ? 'down' : 'up', clear });
  const shown = useRef(false);
  shown.current = place !== null;
  const swatchesShown = useRef(false);
  swatchesShown.current = swatches !== null;
  const edgeRef = useRef(edge);
  edgeRef.current = edge;

  // Read again for whatever moves the words or the room: typing and formatting, a scroll, a cell that grew, zoom and pin.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      if (editor.isDestroyed) return;
      const words = wordsBox(editor);
      chosen.current = words;
      const room = wordRoom(wrap, edgeRef.current(wrap));
      // The link field, or the message under it about a link it would not take.
      const link = editor.view.dom.closest('td')?.querySelector('.v3-bk-link');
      const field = (link?.nextElementSibling?.matches('.v3-bk-problem') ? link.nextElementSibling : link)?.getBoundingClientRect();
      const size = { width: el.offsetWidth, height: el.offsetHeight };
      const next = words && placeWordBar(words, room, size, field);
      if (!next) {
        // The second row can be what no longer fits: it shuts rather than take the whole bar away.
        const extra = el.querySelector<HTMLElement>('.v3-wb-more');
        if (words && extra && placeWordBar(words, room, { ...size, height: size.height - extra.offsetHeight }, field)) {
          // Focus in the row that shuts would be lost with it.
          if (extra.contains(document.activeElement)) editor.view.focus();
          return setMore(false);
        }
        // A hidden button cannot keep the focus: it goes back to the words.
        if (el.contains(document.activeElement)) editor.view.focus();
      }
      setPlace((prev) => (prev && next && prev.top === next.top && prev.left === next.left && prev.under === next.under ? prev : next));
    };
    read();
    editor.on('transaction', read);
    document.addEventListener('scroll', read, true);
    window.addEventListener('resize', read);
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(read) : null;
    // The notice strip moves the rows without resizing the table.
    for (const watched of [el, wrap, wrap.querySelector('.v3-bk-grid'), wrap.querySelector('.v3-bk-strip')]) if (watched) sizes?.observe(watched);
    // Zoom and the pin are written on the table itself, and a refused link marks its field.
    const marks = new MutationObserver(read);
    marks.observe(wrap, { subtree: true, attributes: true, attributeFilter: ['style', 'data-free', 'aria-invalid'] });
    return () => {
      editor.off('transaction', read);
      document.removeEventListener('scroll', read, true);
      window.removeEventListener('resize', read);
      sizes?.disconnect();
      marks.disconnect();
    };
  }, [editor, wrap, more, link.open]);

  // Swatches hang from a button, so they shut when the bar moves. Focus in them goes back to that button.
  useEffect(() => {
    if (ref.current?.querySelector('.tc-pop')?.contains(document.activeElement)) close();
    else dismiss();
  }, [place?.top, place?.left, dismiss, close]);

  // Keys pressed in the words that are the bar's: Alt+F10 goes into it, and Escape shuts swatches a press opened.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (editor.isDestroyed || !editor.view.dom.contains(event.target as Node)) return;
      const shut = event.key === 'Escape' && swatchesShown.current;
      const enter = shown.current && event.key === 'F10' && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
      if (!shut && !enter) return;
      // Ahead of the cell, whose Escape closes it and drops what was typed.
      event.preventDefault();
      event.stopPropagation();
      if (shut) dismiss();
      else ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [editor, dismiss]);

  const onKeyDown = (event: ReactKeyboardEvent) => {
    const handled = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    const backToWords = () => {
      handled();
      dismiss();
      editor.view.focus();
    };
    // Tab leaves the bar for the words, never the cell.
    if (event.key === 'Tab') return backToWords();
    // The swatches have their own arrows and Escape.
    if ((event.target as Element).closest('.tc-pop')) return;
    if (event.key === 'Escape') return backToWords();
    const step = STEPS[event.key];
    if (step === undefined && event.key !== 'Home' && event.key !== 'End') return;
    handled();
    const all = [...(ref.current?.querySelectorAll<HTMLButtonElement>('.v3-wb-row > button') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = step !== undefined ? (at + step + all.length) % all.length : event.key === 'Home' ? 0 : all.length - 1;
    all[to]?.focus();
  };

  const moreLabel = more ? 'Fewer tools' : 'More tools';
  // Out of the page's Tab order: Alt+F10 is the way in.
  return (
    <div
      ref={ref}
      className="v3-wb"
      role="toolbar"
      aria-label={WORD_TOOLS_NAME}
      aria-keyshortcuts="Alt+F10"
      {...{ [SHARED_BAR_ATTR]: '' }}
      style={place ? { top: place.top, left: place.left } : { visibility: 'hidden' }}
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={onKeyDown}
    >
      <div className="v3-wb-row">
        {first.map((tool) => (
          <FormatToolButton key={tool.label} tool={tool} tabIndex={-1} />
        ))}
        <i className="v3-wb-sep" aria-hidden="true" />
        <button type="button" tabIndex={-1} aria-label={moreLabel} title={moreLabel} aria-expanded={more} onClick={() => setMore((open) => !open)}>
          <EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />
        </button>
      </div>
      {more ? (
        <div className="v3-wb-row v3-wb-more">
          {rest.map((tool) => (
            <FormatToolButton key={tool.label} tool={tool} tabIndex={-1} />
          ))}
        </div>
      ) : null}
      {swatches}
    </div>
  );
}
