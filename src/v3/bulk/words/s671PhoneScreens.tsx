'use client';

import { useEffect, useMemo } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { selectedWords } from '@/v3/bulk/caretInView';
import { R6Screen } from '@/v3/live-edit/fixtures/screens';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { selectSceneWords } from './selectSceneWords';
import './words.css';

export type PhoneScene = 'cell' | 'words' | 'colour' | 'link' | 'large' | 'end' | 'gap-mc1' | 'gap-sermon';

/**
 * Where a picture's table stands: `end` scrolled to its end, `row` with the last row just above the cell bar, `bar` with
 * the selected words just above the cell bar.
 */
interface Stand {
  /** The text of the cell, for a cell that is not the last row's Detail cell. */
  find?: string;
  /** The characters selected in the cell. */
  chars?: number;
  /** The tool pressed. */
  press?: string;
  /** The Runsheet text size. */
  size?: number;
  /** The tool row is scrolled to its last tool. */
  rowEnd?: boolean;
  stand: 'end' | 'row' | 'bar';
}
/** The characters selected in each picture, what it then does, and where the table stands. */
const SCENES: Record<PhoneScene, Stand> = {
  cell: { stand: 'end' },
  words: { chars: 13, stand: 'end' },
  colour: { chars: 13, press: 'Text colour', stand: 'end' },
  link: { chars: 13, press: 'Attach link', stand: 'end' },
  large: { chars: 13, size: 3, stand: 'row' },
  end: { chars: 13, rowEnd: true, stand: 'end' },
  // Issue 671 R3-1: a cell in the middle of the table, its first words selected just above the cell bar, before the swatches open.
  'gap-mc1': { find: 'Welcome and invite', chars: 11, stand: 'bar' },
  'gap-sermon': { find: 'Rooted, part', chars: 12, stand: 'bar' },
};
const DETAIL_COL = 3;
const LAST_ROW = 12;
/** The on-screen keyboard of the pictures, in px, under the 390 wide screen. A picture's test aid, not design. */
const PICTURE_KEYBOARD = 291;
/** The space between the last row and the cell bar in the large picture, in px. */
const PICTURE_ROW_GAP = 12;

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

/** Issue 671 R3-1: the selected words of a gap picture end this far above the cell bar, where the pictures stand them. */
const ABOVE_BAR = 8;
/** Time for the table to settle after a cell opens: the table brings an opened cell into view first. */
const SETTLE_MS = 300;

/** On the page's root once a gap picture has placed the table (swatches.pw.ts waits for it). */
const STOOD = 'data-s671-stood';

/** The cell whose text holds `text`. */
const cellWith = (text: string) => () =>
  [...document.querySelectorAll<HTMLElement>('.v3-bk-grid [data-cell]')].find((el) => el.textContent?.includes(text)) ?? null;

/** Moves the table so the selected words end ABOVE_BAR px above the cell bar, as the gap pictures stand them. */
function standAboveBar() {
  const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap');
  const bar = document.querySelector<HTMLElement>('.v3-cb');
  const editor = document.querySelector<HTMLElement>('.v3-bk-grid .ProseMirror');
  const words = editor && selectedWords(editor);
  if (wrap && bar && words) wrap.scrollTop += words.bottom - (bar.getBoundingClientRect().top - ABOVE_BAR);
}

/** Plays a picture as a person does: scroll to the last row (or find the cell), double-tap the cell, select the words, press a tool. */
function usePhoneSteps(scene: PhoneScene) {
  useEffect(() => {
    const { chars, press, size, rowEnd, find, stand } = SCENES[scene];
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
    const cell = find ? cellWith(find) : () => document.querySelector<HTMLElement>('.v3-bk-grid [data-cell="' + LAST_ROW + ':' + DETAIL_COL + '"]');
    const toEnd = () => {
      const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap');
      if (wrap) wrap.scrollTop = wrap.scrollHeight;
    };
    const toRow = () => {
      const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap');
      const row = cell()?.closest('tr');
      const bar = document.querySelector('.v3-cb');
      if (wrap && row && bar) wrap.scrollTop += row.getBoundingClientRect().bottom + PICTURE_ROW_GAP - bar.getBoundingClientRect().top;
    };
    /** The keyboard and the link field change the room after a step: the table is held in its place until they have. */
    const hold = (ticks = 20) => {
      timers.push(
        window.setTimeout(() => {
          if (stand === 'row') toRow();
          else toEnd();
          if (ticks > 1) hold(ticks - 1);
        }, 100),
      );
    };
    when(cell, (target) => {
      if (size !== undefined) root.setAttribute('data-tc-size', String(size));
      if (stand !== 'bar') toEnd();
      target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      // The editor takes the focus and puts the caret at its end first.
      when(
        () => document.activeElement?.closest<HTMLElement>('.v3-bk-grid .ProseMirror'),
        (box) => {
          if (chars === undefined) return hold();
          if (!selectSceneWords(box, chars)) return;
          if (stand === 'bar') {
            // The mark says the scene has placed the table and will not move it again.
            timers.push(
              window.setTimeout(() => {
                standAboveBar();
                root.setAttribute(STOOD, '');
              }, SETTLE_MS),
            );
            return;
          }
          const toolRow = () => document.querySelector<HTMLElement>('.v3-cb-scroll');
          if (press) {
            when(
              () => toolRow()?.querySelector<HTMLElement>('[aria-label="' + press + '"]'),
              (button) => {
                button.click();
                // The link field changes the room, so the table is held after that press. The colour picture stands as the
                // stamped one: placed once before the cell opens, and left to the open swatches to move (R3-1).
                if (press === 'Attach link') hold();
              },
              200,
            );
            return;
          }
          if (rowEnd) when(toolRow, (tools) => void (tools.scrollLeft = tools.scrollWidth), 200);
          hold();
        },
        200,
      );
    });
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      root.removeAttribute(STOOD);
      if (size === undefined) return;
      if (before === null) root.removeAttribute('data-tc-size');
      else root.setAttribute('data-tc-size', before);
    };
  }, [scene]);
}

/** The letter rows of the keyboard the pictures were taken with; the last row is the space row. */
const KEY_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

/** The keyboard of the pictures, drawn at the foot of the screen under the cell bar. A test aid, not design. */
function PictureKeyboard() {
  return (
    <div className="v3-pk" aria-hidden="true" style={{ height: PICTURE_KEYBOARD }}>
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
