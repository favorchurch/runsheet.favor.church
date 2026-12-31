'use client';

import { useEffect, useMemo } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { WHEEL_CAP, WHEEL_RATE } from '@/v3/bulk/zoom/zoomModel';
import { R6Screen } from '@/v3/live-edit/fixtures/screens';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import './words.css';

export type WordsScene = 'words' | 'more' | 'colour' | 'link' | 'top' | 'first' | 'lastcol' | 'zoom60' | 'zoom200' | 'small' | 'large' | 'none';

interface Steps {
  row: number;
  /** How many characters are selected; none leaves the caret where the editor put it. */
  chars: number;
  /** The button then pressed. */
  press?: string;
  scrollTo?: number;
  /** Opened in the last column instead of Detail. */
  lastColumn?: boolean;
  /** The table's zoom. */
  scale?: number;
  /** The Runsheet text size. */
  size?: number;
}

const LAST_ROW = 12;

/** What each picture does before it is taken. */
const SCENES: Record<WordsScene, Steps> = {
  words: { row: LAST_ROW, chars: 13 },
  more: { row: LAST_ROW, chars: 13, press: 'More tools' },
  colour: { row: LAST_ROW, chars: 13, press: 'Text colour' },
  link: { row: LAST_ROW, chars: 13, press: 'Attach link' },
  // The words have left the table's room, so the bar is hidden.
  top: { row: 0, chars: 16, scrollTo: 235 },
  // Under the headings there is no room above, so the bar is below.
  first: { row: 0, chars: 16 },
  lastcol: { row: 1, chars: 8, lastColumn: true },
  // A table zooms out no further than fits it whole: 60% needs a window of 1200 or less.
  zoom60: { row: LAST_ROW, chars: 9, scale: 0.6 },
  zoom200: { row: LAST_ROW, chars: 9, scale: 2 },
  small: { row: LAST_ROW, chars: 13, size: -3 },
  large: { row: LAST_ROW, chars: 13, size: 3 },
  none: { row: LAST_ROW, chars: 0 },
};
const DETAIL_COL = 3;

/** Ctrl+scroll over the table's corner, in steps, until it has this scale. */
function zoomTo(wrap: HTMLElement, scale: number) {
  const at = wrap.getBoundingClientRect();
  for (let left = -Math.log(scale) / WHEEL_RATE; Math.abs(left) > 1e-6; ) {
    const deltaY = Math.max(-WHEEL_CAP, Math.min(WHEEL_CAP, left));
    wrap.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY, clientX: at.left, clientY: at.top }));
    left -= deltaY;
  }
}

/** A Save that stores nothing. */
const stored = async (input: SaveDraftInput) => ({ status: 'saved', saveKey: input.saveKey, items: [], conflicts: [], newIds: {}, changes: [] }) as unknown as SaveDraftResult;

/** Plays a picture as a person does: set the table up, double-click the cell, select the words, press a button. */
function useWordSteps(scene: WordsScene) {
  useEffect(() => {
    const { row, chars, press, scrollTo, lastColumn, scale, size } = SCENES[scene];
    const root = document.documentElement;
    const before = root.getAttribute('data-tc-size');
    const timers: number[] = [];
    /** Waits until `found` answers, then carries on with what it found. */
    const when = <T,>(found: () => T | null | undefined, then: (value: T) => void, delay = 100, tries = 100) => {
      timers.push(
        window.setTimeout(() => {
          const value = found();
          if (value) then(value);
          else if (tries > 0) when(found, then, delay, tries - 1);
        }, delay),
      );
    };
    const cell = () => {
      const col = lastColumn ? document.querySelectorAll('.v3-bk-grid thead th').length - 1 : DETAIL_COL;
      return document.querySelector<HTMLElement>('.v3-bk-grid [data-cell="' + row + ':' + col + '"]');
    };
    when(cell, (target) => {
      const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap');
      if (size !== undefined) root.setAttribute('data-tc-size', String(size));
      if (wrap && scale !== undefined) zoomTo(wrap, scale);
      if (wrap && row === LAST_ROW) wrap.scrollTop = wrap.scrollHeight;
      target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      if (!chars) return;
      // The editor takes the focus and puts the caret at its end first.
      when(
        () => document.activeElement?.closest<HTMLElement>('.v3-bk-grid .ProseMirror'),
        (box) => {
          const text = document.createTreeWalker(box, NodeFilter.SHOW_TEXT).nextNode();
          if (!text) return;
          const range = document.createRange();
          range.setStart(text, 0);
          range.setEnd(text, chars);
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
          if (scrollTo !== undefined) timers.push(window.setTimeout(() => wrap && (wrap.scrollTop = scrollTo), 200));
          if (press) when(() => document.querySelector<HTMLElement>('.v3-wb [aria-label="' + press + '"]'), (button) => button.click(), 200);
        },
        200,
      );
    });
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      if (size === undefined) return;
      if (before === null) root.removeAttribute('data-tc-size');
      else root.setAttribute('data-tc-size', before);
    };
  }, [scene]);
}

/** The 9:00 AM service of Sun 13 December in the table, with the day's other services as tabs. */
export function S671WordsScreen({ scene }: { scene: WordsScene }) {
  const draft = useMemo<DraftHost>(() => ({ identity: null, tabs: null, send: stored }), []);
  const tabs = useMemo(() => ({ href: (id: number) => '?service=' + id, navigate: () => undefined }), []);
  useWordSteps(scene);
  return <R6Screen service="sun9" editing bulk clock="before" compare draft={draft} tabs={tabs} />;
}
