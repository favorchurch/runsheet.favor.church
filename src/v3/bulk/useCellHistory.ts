'use client';

import { useEffect, useRef } from 'react';
import { offerStep, silentStepPending, stepBackSilently, withoutOverlay } from '@/v3/ui/overlayHistory';

const ENTRY = 'v3BulkCell';

/**
 * Takes our step back, unless the page has moved on from it (a link followed, or another view pushed, with a cell
 * open): then it is not ours to pop. Our step is known by its address, not its history state: a server action that
 * reloads the plan has Next replace the entry's state with its own, dropping our mark (review of #399).
 */
function takeStepBack(href: string | null): boolean {
  if (href === null || window.location.href !== href) return false;
  stepBackSilently();
  return true;
}

/**
 * Browser Back closes an open cell and stays on Bulk edit (A3). Opening a cell adds one history step;
 * Back takes it and `close` runs. Closing a cell any other way takes the step back with history.back(),
 * which lands later: that popstate is ours and closes nothing, so a cell opened again at once (Escape, then
 * F2) is kept and gets its own step once the first has gone (S4).
 *
 * Returns what to call as an overlay opens from an open cell (the song's details): the cell's step is then the
 * overlay's, so no history.back() is on its way to take the overlay's own step with it.
 */
export function useCellHistory(open: boolean, close: () => void): () => void {
  const state = useRef({ entry: false, skip: 0, open, href: null as string | null });
  const closeRef = useRef(close);
  closeRef.current = close;
  state.current.open = open;

  const push = () => {
    offerStep(null);
    window.history.pushState({ ...withoutOverlay(window.history.state), [ENTRY]: true }, '');
    state.current.entry = true;
    state.current.href = window.location.href;
  };

  useEffect(() => {
    const now = state.current;
    if (open) {
      // A step is still on its way back, ours or a closed sheet's: the popstate that takes it puts this cell's step in.
      // A step added before then could be the one taken, or drop the other and leave it waited for.
      if (!now.entry && now.skip === 0 && !silentStepPending()) push();
    } else if (now.entry) {
      now.entry = false;
      if (takeStepBack(now.href)) now.skip += 1;
    }
  }, [open]);

  useEffect(() => {
    const onPop = () => {
      const now = state.current;
      if (now.skip > 0) {
        now.skip -= 1;
        if (now.skip === 0 && now.open && !now.entry && !silentStepPending()) push();
        return;
      }
      if (!now.entry) {
        if (now.open && !silentStepPending()) push();
        return;
      }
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

  return () => {
    const now = state.current;
    if (!now.entry) return;
    now.entry = false;
    if (window.location.href === now.href) offerStep(now.href);
  };
}
