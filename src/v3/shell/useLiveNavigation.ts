'use client';

import { useEffect, useState } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { readCampusClock } from '@/lib/runsheetLiveProgress';
import type { TodayService } from '@/v3/runsheet-tab/schedule';
import { discoverNav, runsheetNav, type ReadLiveNav, type RunsheetNav } from './liveNavigation';

const DISCOVERY_MS = 120_000;
const SERVICE_DAY_REFRESH_MS = 15_000;

function nextBoundary(services: readonly TodayService[], now: Date): number {
  let delay = Infinity;
  for (const service of services) {
    const clock = readCampusClock(now, service.timeZone);
    if (clock.dateKey !== service.dateKey) continue;
    for (const boundary of [service.window.start, Math.min(service.window.end, 24 * 60)]) {
      const remaining = (boundary - clock.minutes) * 60_000 - now.getMilliseconds();
      if (remaining > 0) delay = Math.min(delay, Math.max(250, Math.round(remaining)));
    }
  }
  return delay;
}

function nextRefresh(services: readonly TodayService[], now: Date): number {
  return services.length ? Math.min(SERVICE_DAY_REFRESH_MS, nextBoundary(services, now)) : DISCOVERY_MS;
}

/**
 * The Runsheet link for the selected service, or null when no service is selected. With a selection
 * it reads that campus's services (never without one) and reports whether this exact service is
 * running. A read for another campus or service, an error or being offline all mean not live.
 */
export function useLiveNavigation(
  readServices: ReadLiveNav | undefined,
  campus: RunsheetCampusCode | null,
  selectedId?: number,
  pathname?: string | null,
  discover = false,
): RunsheetNav | null {
  const [read, setRead] = useState<{ campus: RunsheetCampusCode; selectedId: number | null; services: TodayService[] } | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => setRead(null), [campus, selectedId, discover]);

  useEffect(() => {
    if (!readServices || !campus || (selectedId === undefined && !discover)) return;
    const scopeCampus = campus;
    const scopeSelectedId = selectedId ?? null;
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
        setRead({ campus: scopeCampus, selectedId: scopeSelectedId, services });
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
  }, [readServices, campus, selectedId, pathname, discover]);

  // The last verified window still expires on the local clock even while a refresh is pending.
  // Keep its timer independent of network requests and tick immediately when returning to the tab.
  useEffect(() => {
    if (!readServices || !read || read.campus !== campus || read.selectedId !== (selectedId ?? null) || !read.services.length) return;
    const { services } = read;
    let timer: number | undefined;
    function tick() {
      window.clearTimeout(timer);
      if (document.hidden || !navigator.onLine) return;
      const stamp = new Date();
      setNow(stamp);
      const delay = nextBoundary(services, stamp);
      if (Number.isFinite(delay)) timer = window.setTimeout(tick, delay);
    }
    tick();
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [read, readServices, campus, selectedId]);

  const current = read?.campus === campus && read.selectedId === (selectedId ?? null) ? read.services : [];
  if (selectedId === undefined && discover) return discoverNav(current, now);
  return runsheetNav(selectedId, current, now);
}
