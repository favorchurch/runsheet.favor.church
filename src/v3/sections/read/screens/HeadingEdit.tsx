'use client';

import React, { useRef, useState } from 'react';
import { checkIsMobile } from '@/components/runsheet/RunsheetTableEditor';
import { STORAGE_KEY_VIEW_MODE, getViewModePreference } from '@/lib/userPreferences';
import { sectionDetails } from '@/v3/sections/fixtures/rows';
import { ClassicScreen } from '../ClassicScreen';
import { useDrive } from '../useDrive';

const DETAILS = sectionDetails('sections');

/** The editor's own choice of cards or table: the saved one, else by width. */
const showsCards = () =>
  window.localStorage.getItem(STORAGE_KEY_VIEW_MODE) ? getViewModePreference() === 'cards' : checkIsMobile();

const fastSongs = (selector: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(selector)).find((row) => row.textContent!.includes('Fast Songs'));

/**
 * The Fast Songs heading as someone editing it meets it. On a phone its card editor is open. On the table its
 * duration cell has been clicked: nothing opens, so the cell is outlined and the screen says what happened.
 */
export default function HeadingEdit() {
  const [clicked, setClicked] = useState(false);
  // The timer may run again before `clicked` is drawn: this stops a second click.
  const sent = useRef(false);
  const [inputs, setInputs] = useState<number | null>(null);
  useDrive(() => {
    if (showsCards()) {
      const card = fastSongs('[id^="card_item_"][data-section]');
      const open = Array.from(card?.querySelectorAll('button') ?? []).find((button) => button.textContent === 'Edit Card');
      open?.click();
      return !!open;
    }
    const row = fastSongs('tbody tr[data-section]');
    const cell = row?.querySelector<HTMLElement>('[data-testid="section-set-time"]');
    if (!row || !cell) return false;
    // Counted once the click is drawn, when the editor has had time to answer it.
    if (clicked) {
      setInputs(row.parentElement!.querySelectorAll('input, textarea, [contenteditable="true"]').length);
      return true;
    }
    if (sent.current) return false;
    sent.current = true;
    cell.click();
    cell.style.outline = 'var(--ring) solid';
    cell.classList.add('outline-pink-600');
    cell.style.outlineOffset = 'calc(-1 * var(--ring))';
    setClicked(true);
    return false;
  });
  return (
    <ClassicScreen
      details={DETAILS}
      note={
        inputs === null ? null : (
          <p data-testid="fixture-note" className="mb-2 rounded-md border border-pink-600 px-2 py-1 text-xs font-semibold text-slate-800">
            Test note: the outlined duration cell of Fast Songs was clicked. Inputs opened in the table: {inputs}.
          </p>
        )
      }
    />
  );
}
