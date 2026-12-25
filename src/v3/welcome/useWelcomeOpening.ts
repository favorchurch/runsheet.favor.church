import { useEffect, useRef, useState } from 'react';
import type { LiveAnswer } from '@/v3/shell/useLiveNavigation';
import { markWelcomeSeen, welcomeDue } from './seen';

const WELCOME_PATHS: readonly string[] = ['/', '/services', '/roster'];

/** A decision later than this after the arrival would open over a page already being read. */
export const DECIDE_WITHIN_MS = 4000;
const PLACEHOLDER_RETRY_MS = 100;

/**
 * What a person does to a page, or to their connection, that rules out opening on this arrival. Not
 * `scroll` or `focus`: the app does both itself (Back to Home). A drag of the window's own scrollbar
 * sends none of these, so it is not seen.
 */
const SPOILERS = ['pointerdown', 'keydown', 'input', 'wheel', 'touchstart', 'offline'];

const OPEN_DIALOG = '[role="dialog"], [role="alertdialog"], dialog[open]';

interface Arrival {
  path: string | null;
  /** performance.now() time of the arrival. */
  at: number;
  spoiled: boolean;
  decided: boolean;
}

/** When the document's first byte arrived: a page load is an arrival from then, not from hydration. */
function pageArrivedAt(): number {
  const [entry] = performance.getEntriesByType?.('navigation') ?? [];
  return (entry as PerformanceNavigationTiming | undefined)?.responseStart ?? 0;
}

/** Another dialog is open (a closed one stays mounted but inert or hidden), or the page failed to load. */
function pageTaken(): boolean {
  if (document.querySelector('.v3-recovery-note')) return true;
  return [...document.querySelectorAll(OPEN_DIALOG)].some((el) => !el.closest('[inert], [aria-hidden="true"]'));
}

/**
 * The opening rule. Each arrival (a page load, or a move inside the app to another path) is decided once,
 * when the shell knows whether a service is running. Once open it stays until closed. A close on the page
 * it opened on records it as seen; leaving that page records nothing and takes the dialog with it.
 */
export function useWelcomeOpening(path: string | null, live: LiveAnswer): { open: boolean; close: () => void } {
  const arrival = useRef<Arrival | null>(null);
  /** The path it opened on, and the address bar's at that moment. */
  const [shown, setShown] = useState<{ path: string; address: string } | null>(null);

  useEffect(() => {
    if (arrival.current?.path !== path) {
      const load = arrival.current === null;
      arrival.current = {
        path,
        at: load ? pageArrivedAt() : performance.now(),
        // A press or key before hydration is only visible through userActivation.
        spoiled: !navigator.onLine || (load && navigator.userActivation?.hasBeenActive === true),
        decided: false,
      };
      setShown(null);
    }
    const current = arrival.current;
    const spoil = () => {
      current.spoiled = true;
    };
    SPOILERS.forEach((type) => window.addEventListener(type, spoil, true));
    return () => SPOILERS.forEach((type) => window.removeEventListener(type, spoil, true));
  }, [path]);

  useEffect(() => {
    const current = arrival.current;
    if (!current || current.decided || live === 'unknown' || path === null || !WELCOME_PATHS.includes(path)) return;
    let retry: number | undefined;
    const decide = () => {
      const late = performance.now() - current.at > DECIDE_WITHIN_MS;
      // The page is still its loading placeholder, which may yet turn into an error page.
      if (!late && document.querySelector('main .v3-pg-sk')) {
        retry = window.setTimeout(decide, PLACEHOLDER_RETRY_MS);
        return;
      }
      current.decided = true;
      if (late || live !== 'quiet' || current.spoiled || pageTaken() || !welcomeDue()) return;
      setShown({ path, address: window.location.pathname });
    };
    decide();
    return () => window.clearTimeout(retry);
  }, [path, live]);

  const close = () => {
    // A Back that leaves the page also closes the dialog: that is not the person closing the welcome.
    if (shown && window.location.pathname === shown.address) markWelcomeSeen();
    setShown(null);
  };

  return { open: shown !== null && shown.path === path, close };
}
