'use client';

import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { useContext, useEffect, useRef } from 'react';
import type { HomeDay } from '@/lib/v3/home/nextServiceDay';
import { whenDeviceClaimed } from '@/v3/offline/OfflineSupport';
import { getOfflineStore } from '@/v3/offline/store';
import type { ConfirmedPerson } from '@/v3/offline/types';
import { dropPreloads, giveBackPreloads, preload, setPreloadsAside } from './preloads';

/** Whether this browser is still this person's. Without a device store another tab's sign-in cannot be seen: no. */
async function isStillTheirs(personId: number): Promise<boolean> {
  try {
    const store = await getOfflineStore();
    return store.onDevice && (await store.currentPersonId()) === personId;
  } catch {
    return false;
  }
}

function maySpend(): boolean {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  return navigator.onLine && !connection?.saveData && document.visibilityState !== 'hidden';
}

/**
 * Loads the runsheets of the day Home shows before one is tapped (issue 644), one at a time and in the cards'
 * order. `day` is the fresh day, or null while there is none on screen; `viewer` null means that nothing may
 * be held. A preload only fetches: nothing of the runsheet runs until it is opened.
 *
 * Someone else can sign in from another tab, so while this one is left no preload stays in the router's
 * memory. They come back once the device is seen to be the same person's still.
 */
export function usePreloadedRunsheets(day: HomeDay | null, viewer: ConfirmedPerson | null): void {
  const router = useContext(AppRouterContext);
  const prefetch = useRef(router?.prefetch);
  prefetch.current = router?.prefetch;
  const left = useRef(false);

  useEffect(() => {
    if (!viewer) return;
    let look = 0;
    const leave = () => {
      look += 1;
      left.current = true;
      setPreloadsAside();
    };
    const come = () => {
      leave();
      if (document.visibilityState === 'hidden') return;
      const mine = look;
      void isStillTheirs(viewer.personId).then((theirs) => {
        if (mine !== look) return;
        if (!theirs) return dropPreloads();
        left.current = false;
        giveBackPreloads();
      });
    };
    window.addEventListener('focus', come);
    window.addEventListener('pageshow', come);
    window.addEventListener('blur', leave);
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', come);
    return () => {
      look += 1;
      window.removeEventListener('focus', come);
      window.removeEventListener('pageshow', come);
      window.removeEventListener('blur', leave);
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', come);
      left.current = false;
      dropPreloads();
    };
  }, [viewer]);

  useEffect(() => {
    if (!viewer || day?.state !== 'ready') return;
    let live = true;
    const go = () => live && !left.current && maySpend();
    void whenDeviceClaimed(viewer.personId).then(async () => {
      for (const { href } of day.cards) {
        if (href && go()) await preload(href, (address) => prefetch.current?.(address), viewer.accessStamp, go);
      }
    });
    return () => {
      live = false;
    };
  }, [day, viewer]);
}
