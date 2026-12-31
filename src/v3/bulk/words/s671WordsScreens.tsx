'use client';

import { useEffect, useMemo } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { R6Screen } from '@/v3/live-edit/fixtures/screens';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import './words.css';

export type WordsScene = 'words' | 'more' | 'colour' | 'link' | 'top';

/** The activity and Detail column of each picture, how many characters are selected, and the button then pressed. */
const SCENES: Record<WordsScene, { row: number; chars: number; press?: string; scrollTo?: number }> = {
  words: { row: 12, chars: 13 },
  more: { row: 12, chars: 13, press: 'More tools' },
  colour: { row: 12, chars: 13, press: 'Text colour' },
  link: { row: 12, chars: 13, press: 'Attach link' },
  // The words have left the table's room, so the bar is hidden.
  top: { row: 0, chars: 16, scrollTo: 235 },
};
const DETAIL_COL = 3;

/** A Save that stores nothing. */
const stored = async (input: SaveDraftInput) => ({ status: 'saved', saveKey: input.saveKey, items: [], conflicts: [], newIds: {}, changes: [] }) as unknown as SaveDraftResult;

/** Plays a picture as a person does: scroll to the last row, double-click the cell, select the words, press a button. */
function useWordSteps(scene: WordsScene) {
  useEffect(() => {
    const { row, chars, press, scrollTo } = SCENES[scene];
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
    const cell = () => document.querySelector<HTMLElement>('.v3-bk-grid [data-cell="' + row + ':' + DETAIL_COL + '"]');
    when(cell, (target) => {
      const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap');
      if (wrap && scrollTo === undefined) wrap.scrollTop = wrap.scrollHeight;
      target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      // The editor takes the focus and puts the caret at its end first.
      when(
        () => (document.activeElement?.closest('.v3-bk-grid .ProseMirror') as HTMLElement | null) ?? null,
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
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [scene]);
}

/** The 9:00 AM service of Sun 13 December in the table, with the day's other services as tabs. */
export function S671WordsScreen({ scene }: { scene: WordsScene }) {
  const draft = useMemo<DraftHost>(() => ({ identity: null, tabs: null, send: stored }), []);
  const tabs = useMemo(() => ({ href: (id: number) => '?service=' + id, navigate: () => undefined }), []);
  useWordSteps(scene);
  return <R6Screen service="sun9" editing bulk clock="before" compare draft={draft} tabs={tabs} />;
}
