'use client';

import { useEffect, useRef } from 'react';

const ENTRY = 'v3BulkCell';

/** Takes our step back, unless the page has moved on from it (a link followed with a cell open): then it is not ours to pop. */
function takeStepBack(): boolean {
  const state: unknown = window.history.state;
  if (!state || typeof state !== 'object' || !(ENTRY in state)) return false;
  window.history.back();
  return true;
}

/**
 * Browser Back closes an open cell and stays on Bulk edit (A3). Opening a cell adds one history step;
 * Back takes it and `close` runs. Closing a cell any other way takes the step back with history.back(),
 * which lands later: that popstate is ours and closes nothing, so a cell opened again at once (Escape, then
 * F2) is kept and gets its own step once the first has gone (S4).
 */
export function useCellHistory(open: boolean, close: () => void): void {
  const state = useRef({ entry: false, skip: 0, open });
  const closeRef = useRef(close);
  closeRef.current = close;
  state.current.open = open;

  const push = () => {
    window.history.pushState({ ...(window.history.state ?? {}), [ENTRY]: true }, '');
    state.current.entry = true;
  };

  useEffect(() => {
    const now = state.current;
    if (open) {
      // A step is still on its way back: the popstate that takes it puts this cell's step in.
      if (!now.entry && now.skip === 0) push();
    } else if (now.entry) {
      now.entry = false;
      if (takeStepBack()) now.skip += 1;
    }
  }, [open]);

  useEffect(() => {
    const onPop = () => {
      const now = state.current;
      if (now.skip > 0) {
        now.skip -= 1;
        if (now.skip === 0 && now.open && !now.entry) push();
        return;
      }
      if (!now.entry) return;
      now.entry = false;
      closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Leaving Bulk edit with a cell open takes its step back, so Back does not stop on a dead step.
  useEffect(
    () => () => {
      const now = state.current;
      if (now.entry) {
        now.entry = false;
        takeStepBack();
      }
    },
    [],
  );
}
