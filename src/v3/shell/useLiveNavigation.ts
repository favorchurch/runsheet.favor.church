'use client';

import { useEffect, useState } from 'react';
import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import { minutesSince, readCampusClock } from '@/lib/runsheetLiveProgress';
import { isAppOutdated, reportActionError } from '@/v3/recovery/appUpdate';
import type { TodayService } from '@/v3/runsheet-tab/schedule';
import { discoverNav, runsheetNav, type ReadLiveNav, type RunsheetNav } from './liveNavigation';

const DISCOVERY_MS = 120_000;
const SERVICE_DAY_REFRESH_MS = 15_000;

function nextBoundary(services: readonly TodayService[], now: Date): number {
  let delay = Infinity;
  for (const service of services) {
    // A window may open the evening before its date and close after it, so the clock is counted from that date.
    const since = minutesSince(service.dateKey, readCampusClock(now, service.timeZone));
    for (const boundary of [service.window.start, service.window.end]) {
      const remaining = (boundary - since) * 60_000 - now.getMilliseconds();
      if (remaining > 0) delay = Math.min(delay, Math.max(250, Math.round(remaining)));
    }
  }
  return delay;
}

function nextRefresh(services: readonly TodayService[], now: Date): number {
  return services.length ? Math.min(SERVICE_DAY_REFRESH_MS, nextBoundary(services, now)) : DISCOVERY_MS;
}

/**
 * Whether a service is running for the campus the shell watches. `quiet` is a known no from a read
 * started for this page, also when there is no campus to ask about. `unknown` is not read yet, and
 * `failed` is a read that did not answer. A running service already known says `running` at once.
 */
export type LiveAnswer = 'unknown' | 'running' | 'quiet' | 'failed';

/**
 * `nav` is the Runsheet link for the selected service, or null when no service is selected. With a selection
 * it reads that campus's services (never without one) and reports whether this exact service is
 * running. A read for another campus or service, an error or being offline all mean not live.
 */
export function useLiveNavigation(
  readServices: ReadLiveNav | undefined,
  campus: RunsheetCampusCode | null,
  selectedId?: number,
  pathname?: string | null,
  discover = false,
): { nav: RunsheetNav | null; answer: LiveAnswer } {
  const [read, setRead] = useState<{ campus: RunsheetCampusCode; services: TodayService[] } | null>(null);
  // The campus and page whose read succeeded, and whose latest read failed, so an older page's read
  // never answers for a new one.
  const [succeeded, setSucceeded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const asked = campus + ' ' + pathname;
  const [now, setNow] = useState(() => new Date());

  // The read is the campus's services, which answers a selected service and discovery alike: only a
  // change of campus invalidates it, so moving between a service and a list page never hides the tab.
  useEffect(() => setRead(null), [campus]);

  useEffect(() => {
    // Kept when the same page reads again. Dropped on leaving it, so coming back waits for its own read.
    setSucceeded((page) => (page === campus + ' ' + pathname ? page : null));
    setFailed(null);
    if (!readServices || !campus || (selectedId === undefined && !discover)) return;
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
      // Once a new version is out, this tab's reads cannot work again until it is reloaded.
      if (!canRead() || pending || isAppOutdated()) return;
      window.clearTimeout(timer);
      pending = true;
      const requestGeneration = generation;
      try {
        const services = await readForCampus();
        if (!canRead() || requestGeneration !== generation) return;
        const checkedAt = new Date();
        setNow(checkedAt);
        setRead({ campus: scopeCampus, services });
        setSucceeded(scopeCampus + ' ' + pathname);
        setFailed(null);
        // Writes invalidate the server window tag. Re-read on the service day and at either
        // boundary, rather than showing or hiding from an old cached plan's timing.
        schedule(nextRefresh(services, checkedAt));
      } catch (error) {
        // Asks for the reload, also when the page has moved on since: it is about the tab, not the page.
        reportActionError(error);
        if (!canRead() || requestGeneration !== generation) return;
        // Fail closed while refreshing promptly; an error is not a confirmed empty day.
        setRead(null);
        setFailed(scopeCampus + ' ' + pathname);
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
    if (!readServices || !read || read.campus !== campus || !read.services.length) return;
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

  const current = read?.campus === campus ? read.services : [];
  const nav = selectedId === undefined && discover ? discoverNav(current, now) : runsheetNav(selectedId, current, now);
  let answer: LiveAnswer = 'unknown';
  if (!readServices || !campus) answer = 'quiet';
  else if (read?.campus === campus && discoverNav(current, now)) answer = 'running';
  else if (read?.campus === campus && succeeded === asked) answer = 'quiet';
  else if (failed === asked) answer = 'failed';
  return { nav, answer };
}
