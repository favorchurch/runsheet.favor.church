'use client';

import { useEffect, useState } from 'react';
import { readCampusClock, type CampusClock } from '@/lib/runsheetLiveProgress';

const TICK_MS = 20_000;

/**
 * The campus wall clock, floored to the minute so the tab re-renders at most once a minute. It
 * starts from the server's reading, so the server render and first paint agree, then follows the
 * device's clock in the campus time zone. `onNewDay` fires when the campus date moves on from the
 * service's date (the tab then needs to look for the new day's service). `frozen` keeps fixtures still.
 */
export function useCampusClock({
  initial,
  timeZone,
  frozen = false,
  onNewDay,
}: {
  initial: CampusClock;
  timeZone: string;
  frozen?: boolean;
  onNewDay?: (dateKey: string) => void;
}): CampusClock {
  const [clock, setClock] = useState<CampusClock>({ dateKey: initial.dateKey, minutes: Math.floor(initial.minutes) });

  useEffect(() => {
    if (frozen) return;
    const tick = () => {
      const next = readCampusClock(new Date(), timeZone);
      const minutes = Math.floor(next.minutes);
      setClock((current) =>
        current.dateKey === next.dateKey && current.minutes === minutes ? current : { dateKey: next.dateKey, minutes },
      );
    };
    tick();
    const interval = window.setInterval(tick, TICK_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [timeZone, frozen]);

  const dateKey = clock.dateKey;
  useEffect(() => {
    if (dateKey !== initial.dateKey) onNewDay?.(dateKey);
    // Only a change of the campus date matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateKey]);

  return clock;
}
