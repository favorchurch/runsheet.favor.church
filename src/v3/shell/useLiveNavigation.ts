'use client';

import { useEffect, useState } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { TodayService } from '@/v3/runsheet-tab/schedule';
import { liveNavHref, type ReadLiveNav } from './liveNavigation';

export function useLiveNavigation(
  readServices: ReadLiveNav | undefined,
  campus: RunsheetCampusCode | null,
  selectedId?: number,
): string | null {
  const [read, setRead] = useState<{ campus: RunsheetCampusCode; services: TodayService[] } | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => setRead(null), [campus]);

  useEffect(() => {
    if (!readServices || !campus || selectedId !== undefined) return;
    const scopeCampus = campus;
    const readForCampus = () => readServices(scopeCampus);
    let current = true;
    let pending = false;
    const tick = () => setNow(new Date());
    async function refresh() {
      tick();
      if (!current || pending || document.hidden || !navigator.onLine) return;
      pending = true;
      try {
        const services = await readForCampus();
        if (current) setRead({ campus: scopeCampus, services });
      } catch {
        if (current) setRead(null);
      } finally {
        pending = false;
      }
    }
    void refresh();
    const clock = window.setInterval(tick, 10_000);
    const poll = window.setInterval(refresh, 120_000);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      current = false;
      window.clearInterval(clock);
      window.clearInterval(poll);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [readServices, campus, selectedId]);

  if (!readServices) return null;
  return liveNavHref(campus, selectedId, read?.campus === campus ? read.services : [], now);
}
