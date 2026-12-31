'use client';

import { useEffect, useMemo } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { R6Screen } from '@/v3/live-edit/fixtures/screens';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import './words.css';

export type PhoneScene = 'cell' | 'words' | 'colour' | 'link';

/** The characters selected in each picture, and the tool then pressed. */
const SCENES: Record<PhoneScene, { chars?: number; press?: string }> = {
  cell: {},
  words: { chars: 13 },
  colour: { chars: 13, press: 'Text colour' },
  link: { chars: 13, press: 'Attach link' },
};
const DETAIL_COL = 3;
const LAST_ROW = 12;
/** The on-screen keyboard of the pictures, in px, under the 390 wide screen. A picture's test aid, not design. */
const PICTURE_KEYBOARD = 291;

/** A Save that stores nothing. */
const stored = async (input: SaveDraftInput) => ({ status: 'saved', saveKey: input.saveKey, items: [], conflicts: [], newIds: {}, changes: [] }) as unknown as SaveDraftResult;

/** The visual viewport of a screen with the keyboard of the pictures up: the cell bar sits on top of it, as on a phone. */
function usePictureKeyboard() {
  useEffect(() => {
    const real = Object.getOwnPropertyDescriptor(window, 'visualViewport');
    const view = { offsetTop: 0, scale: 1, addEventListener: () => undefined, removeEventListener: () => undefined, get height() { return window.innerHeight - PICTURE_KEYBOARD; } };
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: view });
    return () => {
      if (real) Object.defineProperty(window, 'visualViewport', real);
      else delete (window as { visualViewport?: unknown }).visualViewport;
    };
  }, []);
}

/** Plays a picture as a person does: scroll to the last row, double-tap the cell, select the words, press a tool. */
function usePhoneSteps(scene: PhoneScene) {
  useEffect(() => {
    const { chars, press } = SCENES[scene];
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
    const cell = () => document.querySelector<HTMLElement>('.v3-bk-grid [data-cell="' + LAST_ROW + ':' + DETAIL_COL + '"]');
    when(cell, (target) => {
      const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap');
      if (wrap) wrap.scrollTop = wrap.scrollHeight;
      target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      // The editor takes the focus and puts the caret at its end first.
      when(
        () => document.activeElement?.closest<HTMLElement>('.v3-bk-grid .ProseMirror'),
        (box) => {
          if (chars === undefined) return;
          const text = document.createTreeWalker(box, NodeFilter.SHOW_TEXT).nextNode();
          if (!text) return;
          const range = document.createRange();
          range.setStart(text, 0);
          range.setEnd(text, chars);
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(range);
          if (press) when(() => document.querySelector<HTMLElement>('.v3-cb-scroll [aria-label="' + press + '"]'), (button) => button.click(), 200);
        },
        200,
      );
    });
    return () => timers.forEach((id) => window.clearTimeout(id));
  }, [scene]);
}

/** The letter rows of the keyboard the pictures were taken with; the last row is the space row. */
const KEY_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

/** The keyboard of the pictures, drawn at the foot of the screen under the cell bar. A test aid, not design. */
function PictureKeyboard() {
  return (
    <div className="v3-pk" aria-hidden="true">
      {KEY_ROWS.map((letters, row) => (
        <div key={letters} className="v3-pk-row">
          {row === 2 && <span className="v3-pk-key v3-pk-fn">⇧</span>}
          {letters.split('').map((letter) => (
            <span key={letter} className="v3-pk-key">{letter}</span>
          ))}
          {row === 2 && <span className="v3-pk-key v3-pk-fn">⌫</span>}
        </div>
      ))}
      <div className="v3-pk-row">
        <span className="v3-pk-key v3-pk-fn v3-pk-wide">123</span>
        <span className="v3-pk-key v3-pk-space">space</span>
        <span className="v3-pk-key v3-pk-fn v3-pk-wide">return</span>
      </div>
    </div>
  );
}

/** The 9:00 AM service of Sun 13 December in the table, on a phone with the keyboard of the pictures up. */
export function S671PhoneScreen({ scene }: { scene: PhoneScene }) {
  const draft = useMemo<DraftHost>(() => ({ identity: null, tabs: null, send: stored }), []);
  const tabs = useMemo(() => ({ href: (id: number) => '?service=' + id, navigate: () => undefined }), []);
  usePictureKeyboard();
  usePhoneSteps(scene);
  return (
    <>
      <R6Screen service="sun9" editing bulk clock="before" compare draft={draft} tabs={tabs} />
      <PictureKeyboard />
    </>
  );
}
