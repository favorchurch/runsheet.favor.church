'use client';

import { useEffect, useState } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import type { TodayService } from '@/v3/runsheet-tab/schedule';
import { liveNavHref, type ReadLiveNav } from './liveNavigation';

const DISCOVERY_MS = 120_000;
const SERVICE_DAY_REFRESH_MS = 15_000;

function nextRefresh(services: readonly TodayService[], now: Date): number {
  if (!services.length) return DISCOVERY_MS;
  let delay = SERVICE_DAY_REFRESH_MS;
  for (const service of services) {
    const clock = readCampusClock(now, service.timeZone);
    if (clock.dateKey !== service.dateKey) continue;
    for (const boundary of [service.window.start, service.window.end]) {
      const remaining = (boundary - clock.minutes) * 60_000 - now.getMilliseconds();
      if (remaining > 0) delay = Math.min(delay, Math.max(250, Math.round(remaining)));
    }
  }
  return delay;
}

export function useLiveNavigation(
  readServices: ReadLiveNav | undefined,
  campus: RunsheetCampusCode | null,
  selectedId?: number,
  pathname?: string | null,
): string | null {
  const [read, setRead] = useState<{ campus: RunsheetCampusCode; services: TodayService[] } | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => setRead(null), [campus, selectedId]);

  useEffect(() => {
    if (!readServices || !campus || selectedId !== undefined) return;
    const scopeCampus = campus;
    const readForCampus = () => readServices(scopeCampus);
    let current = true;
    let pending = false;
    let generation = 0;
    let timer: number | undefined;
    const canRead = () => current && !document.hidden && navigator.onLine;
    function schedule(delay: number) {
      if (canRead()) timer = window.setTimeout(refresh, delay);
    }
    async function refresh() {
      if (!canRead() || pending) return;
      window.clearTimeout(timer);
      pending = true;
      const requestGeneration = generation;
      try {
        const services = await readForCampus();
        if (!canRead() || requestGeneration !== generation) return;
        const checkedAt = new Date();
        setNow(checkedAt);
        setRead({ campus: scopeCampus, services });
        // Writes invalidate the server window tag. Re-read on the service day and at either
        // boundary, rather than showing or hiding from an old cached plan's timing.
        schedule(nextRefresh(services, checkedAt));
      } catch {
        if (!canRead() || requestGeneration !== generation) return;
        // Fail closed while refreshing promptly; an error is not a confirmed empty day.
        setRead(null);
        schedule(SERVICE_DAY_REFRESH_MS);
      } finally {
        pending = false;
        // Reconnect may have arrived during the invalidated request.
        if (requestGeneration !== generation && canRead()) void refresh();
      }
    }
    function pause() {
      window.clearTimeout(timer);
    }
    function onOffline() {
      generation += 1;
      pause();
      setRead(null);
    }
    function onVisibility() {
      if (document.hidden) pause();
      else void refresh();
    }
    void refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      current = false;
      pause();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [readServices, campus, selectedId, pathname]);

  if (!readServices) return null;
  return liveNavHref(campus, selectedId, read?.campus === campus ? read.services : [], now);
}
