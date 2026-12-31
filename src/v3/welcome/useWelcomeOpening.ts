import { useEffect, useRef, useState } from 'react';
import type { LiveAnswer } from '@/v3/shell/useLiveNavigation';
import { markWelcomeSeen, welcomeDue } from './seen';

const WELCOME_PATHS: readonly string[] = ['/', '/services', '/roster'];

/** A decision later than this after the arrival would open over a page already being read. */
export const DECIDE_WITHIN_MS = 4000;
const PLACEHOLDER_RETRY_MS = 100;

/**
 * What a person does to a page, or to their connection, that rules out opening on this arrival. Not
 * `focus`: the app does that itself (Back to Home). `scroll` is counted apart.
 */
const SPOILERS = ['pointerdown', 'keydown', 'input', 'wheel', 'touchstart', 'offline'];
/**
 * A drag of the window's scrollbar, where the browser sends no `pointerdown` for it, shows only as `scroll`.
 * It passes many positions, while the app and the browser only jump: to the top, then to a kept position.
 * A third position is a person.
 */
const DRAGGED_POSITIONS = 3;

const OPEN_DIALOG = '[role="dialog"], [role="alertdialog"], dialog[open]';

interface Arrival {
  path: string | null;
  /** performance.now() time of the arrival. */
  at: number;
  spoiled: boolean;
  decided: boolean;
}

function pageLoad(): PerformanceNavigationTiming | undefined {
  return (performance.getEntriesByType?.('navigation') ?? [])[0] as PerformanceNavigationTiming | undefined;
}

/**
 * Use of a page load before hydration, when nothing was listening yet: a press or a key shows in
 * userActivation, a scroll in the position of a fresh visit (a reload or Back restores one by itself).
 */
function usedBeforeHydration(): boolean {
  return navigator.userActivation?.hasBeenActive === true || (window.scrollY > 0 && pageLoad()?.type === 'navigate');
}

/**
 * Another dialog is open (a closed one stays mounted but inert or hidden), or something on the page
 * failed to load: the error page, and the load errors of Home, Services and Roster, are all alerts.
 */
function pageTaken(): boolean {
  if (document.querySelector('main [role="alert"]:not(:empty)')) return true;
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
        // A page load is an arrival from the document's first byte, not from hydration.
        at: load ? (pageLoad()?.responseStart ?? 0) : performance.now(),
        spoiled: !navigator.onLine || (load && usedBeforeHydration()),
        decided: false,
      };
      setShown(null);
    }
    const current = arrival.current;
    const spoil = () => {
      current.spoiled = true;
    };
    const positions = new Set<number>();
    // Not captured, so an inner scroller's events, which do not bubble, are not counted.
    const onScroll = () => {
      if (positions.add(window.scrollY).size >= DRAGGED_POSITIONS) spoil();
    };
    SPOILERS.forEach((type) => window.addEventListener(type, spoil, true));
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      SPOILERS.forEach((type) => window.removeEventListener(type, spoil, true));
      window.removeEventListener('scroll', onScroll);
    };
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
