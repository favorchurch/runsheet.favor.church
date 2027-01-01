'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';

/**
 * Asks the server for the page again. A tap or a history step meanwhile makes Next drop that question and never
 * answer it, so `dropped` goes up by one once Next has settled after such a step. A question that failed with no
 * step in between does not count, so a caller that asks again for each drop cannot go round.
 */
export function useAsk(router: { refresh: () => void } | null): { ask: () => void; dropped: number } {
  const [pending, start] = useTransition();
  const [dropped, setDropped] = useState(0);
  const asking = useRef(false);
  const stepped = useRef(false);

  useEffect(() => {
    const step = () => {
      stepped.current = asking.current;
    };
    // Capture, so it is seen whatever handles the tap.
    document.addEventListener('click', step, true);
    window.addEventListener('popstate', step);
    return () => {
      document.removeEventListener('click', step, true);
      window.removeEventListener('popstate', step);
    };
  }, []);

  useEffect(() => {
    if (pending || !asking.current) return;
    asking.current = false;
    if (stepped.current) setDropped((n) => n + 1);
  }, [pending]);

  const ask = useCallback(() => {
    if (!router) return;
    asking.current = true;
    stepped.current = false;
    start(() => router.refresh());
  }, [router]);
  return { ask, dropped };
}
