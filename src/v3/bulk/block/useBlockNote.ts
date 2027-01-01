'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface BlockNoteText {
  text: string;
  /** Which saying this is: the same words said again are said again. */
  n: number;
}

/** How long a note stays when nothing else is done. */
const NOTE_MS = 7000;
/** A key that only changes what the next one does is not yet the next action. */
const MODIFIERS = new Set(['Shift', 'Control', 'Meta', 'Alt', 'CapsLock']);

/** The note a block action leaves at the block (issue 671): it goes after 7 seconds, or with the next press or key. */
export function useBlockNote() {
  const [note, setNote] = useState<BlockNoteText | null>(null);
  const said = useRef(0);
  const say = useCallback((text: string) => setNote({ text, n: (said.current += 1) }), []);

  useEffect(() => {
    if (!note) return;
    const leave = () => setNote(null);
    const onKey = (event: KeyboardEvent) => {
      if (!MODIFIERS.has(event.key)) leave();
    };
    const timer = window.setTimeout(leave, NOTE_MS);
    document.addEventListener('pointerdown', leave, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', leave, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [note]);

  return { note, say };
}
