import { OVERLAY_KEY, silentStepPending } from '@/v3/ui/overlayHistory';

/** Long enough for the closing sheet to step back; a Back that never comes does not hold the save. */
const STEP_MS = 500;

/**
 * Settles once the closing editor has taken back its history entry. Next drops a server action's
 * router slot, and re-renders the page, when a history step lands while it is running, so a change
 * made from the sheet is sent just after that step, and after an earlier sheet's that has not landed
 * yet. Nothing when the sheet holds no entry and no step is on its way.
 */
export function sheetClosed(): Promise<void> | undefined {
  const state: unknown = window.history.state;
  const held = Boolean(state) && typeof state === 'object' && OVERLAY_KEY in (state as object);
  if (!held && !silentStepPending()) return undefined;
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener('popstate', landed);
      clearTimeout(timer);
      resolve();
    };
    // One step landed with another still behind it: that one counts too.
    const landed = () => {
      if (!silentStepPending()) done();
    };
    const timer = setTimeout(done, STEP_MS);
    window.addEventListener('popstate', landed);
  });
}
