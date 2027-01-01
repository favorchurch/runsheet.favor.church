'use client';

import { useEffect, useRef } from 'react';

const ENTRY = 'v3BulkCell';

/**
 * Takes our step back, unless the page has moved on from it (a link followed, or another view pushed, with a cell
 * open): then it is not ours to pop. Our step is known by its address, not its history state: a server action that
 * reloads the plan has Next replace the entry's state with its own, dropping our mark (review of #399).
 */
function takeStepBack(href: string | null): boolean {
  if (href === null || window.location.href !== href) return false;
  window.history.back();
  return true;
}

/**
 * Browser Back closes an open cell and stays on Bulk edit (A3). Opening a cell adds one history step;
 * Back takes it and `close` runs. Closing a cell any other way takes the step back with history.back(),
 * which lands later: that popstate is ours and closes nothing, so a cell opened again at once (Escape, then
 * F2) is kept and gets its own step once the first has gone (S4).
 *
 * Returns a runner for what opens over the table with a step of its own (the song's details): it runs at once with no
 * step of ours about, and otherwise when the closed cell's step has gone, which would take the new one with it.
 */
export function useCellHistory(open: boolean, close: () => void): (run: () => void) => void {
  const state = useRef({ entry: false, skip: 0, open, href: null as string | null });
  const closeRef = useRef(close);
  closeRef.current = close;
  state.current.open = open;
  const waiting = useRef<(() => void) | null>(null);

  const push = () => {
    window.history.pushState({ ...(window.history.state ?? {}), [ENTRY]: true }, '');
    state.current.entry = true;
    state.current.href = window.location.href;
  };

  useEffect(() => {
    const now = state.current;
    if (open) {
      // A step is still on its way back: the popstate that takes it puts this cell's step in.
      if (!now.entry && now.skip === 0) push();
    } else if (now.entry) {
      now.entry = false;
      if (takeStepBack(now.href)) now.skip += 1;
      else waiting.current = null;
    }
  }, [open]);

  useEffect(() => {
    const onPop = () => {
      const now = state.current;
      if (now.skip > 0) {
        now.skip -= 1;
        if (now.skip > 0) return;
        const run = waiting.current;
        waiting.current = null;
        if (now.open && !now.entry) push();
        else run?.();
        return;
      }
      if (!now.entry) return;
      now.entry = false;
      closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Leaving Bulk edit with a cell open takes its step back, so Back does not stop on a dead step. It waits a task, so
  // the view switch that unmounted the grid has pushed its own entry first: then the address has moved on and the
  // step stays (Back from that view returns to Bulk edit), rather than a late Back popping the new view (review of #399).
  useEffect(
    () => () => {
      const now = state.current;
      if (!now.entry) return;
      now.entry = false;
      const href = now.href;
      window.setTimeout(() => takeStepBack(href), 0);
    },
    [],
  );

  return (run) => {
    const now = state.current;
    if (now.entry || now.skip > 0) waiting.current = run;
    else run();
  };
}
