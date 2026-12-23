import { OVERLAY_KEY } from '@/v3/ui/overlayHistory';

/** Long enough for the closing sheet to step back; a Back that never comes does not hold the save. */
const STEP_MS = 500;

/**
 * Settles once the closing editor has taken back its history entry. Next drops a server action's
 * router slot, and re-renders the page, when a history step lands while it is running, so a change
 * made from the sheet is sent just after that step. Nothing when the sheet holds no entry.
 */
export function sheetClosed(): Promise<void> | undefined {
  const state: unknown = window.history.state;
  if (!state || typeof state !== 'object' || !(OVERLAY_KEY in state)) return undefined;
  return new Promise((resolve) => {
    const done = () => {
      window.removeEventListener('popstate', done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, STEP_MS);
    window.addEventListener('popstate', done);
  });
}
