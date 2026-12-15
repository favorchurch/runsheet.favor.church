'use client';

import { useEffect, useRef } from 'react';

/** How long a returning list waits for its content to be tall enough before it scrolls as far as it can. */
export const RESTORE_GIVE_UP_MS = 2500;

const USER_INPUT = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

/**
 * Scrolls the window to y once the page is tall enough to hold it. A list that returns from a
 * loading state is short at first. Any input from the person ends the wait. Returns a cancel.
 */
export function restoreScroll(y: number, giveUpMs = RESTORE_GIVE_UP_MS): () => void {
  const started = performance.now();
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    USER_INPUT.forEach((type) => window.removeEventListener(type, stop));
  };
  const step = () => {
    const reachable = document.documentElement.scrollHeight - window.innerHeight;
    if (reachable >= y || performance.now() - started >= giveUpMs) {
      window.scrollTo(0, Math.min(y, Math.max(reachable, 0)));
      stop();
      return;
    }
    frame = requestAnimationFrame(step);
  };
  USER_INPUT.forEach((type) => window.addEventListener(type, stop, { passive: true }));
  step();
  return stop;
}

/** The service list is the one page a person comes back to from deeper in the app (C4). */
const LIST = '/services';
const isDeeper = (path: string | null) => path !== null && path.startsWith(`${LIST}/`);

/**
 * Services returns at the scroll position it was left at (SPEC 14.3 C4): the position is kept while
 * the list shows, and put back when the person arrives from a service or template under it, by
 * the back arrow or the browser's back button.
 */
export function useServicesScrollReturn(pathname: string | null): void {
  const position = useRef(0);
  const current = useRef(pathname);
  const previous = useRef<string | null>(null);

  useEffect(() => {
    // The address, not the path this component last saw: when the page is replaced it scrolls itself to
    // the top, and that scroll must not be taken for the person's own. The address is already the new one.
    const onScroll = () => {
      if (window.location.pathname === LIST) position.current = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    previous.current = current.current;
    current.current = pathname;
    if (pathname !== LIST) return;
    if (!isDeeper(previous.current)) {
      // Arriving from anywhere else starts at the top, so nothing from an earlier visit is kept.
      position.current = 0;
      return;
    }
    if (position.current > 0) return restoreScroll(position.current);
  }, [pathname]);
}
