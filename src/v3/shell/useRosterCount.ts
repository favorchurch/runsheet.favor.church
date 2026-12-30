'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RosterCount } from '@/lib/v3/roster/rosterModel';
import { isAppOutdated } from '@/v3/recovery/appUpdate';

/** Stands for "read long ago": the next page or return to the tab reads the number. 0 is "nothing asked yet". */
const OVERDUE = 1;
/** How old the number may get before the next page or a return to the tab reads it again. There is no timer. */
export const COUNT_MAX_AGE_MS = 5 * 60_000;
/** The first read of a load waits this long, so the page's own reads go first. */
export const FIRST_READ_WAIT_MS = 1_000;

/** Home sends the number with its own roster read, and Roster shows the assignments themselves. */
const PAGES_WITH_A_COUNT = ['/', '/roster'];

export interface RosterCountReports {
  /**
   * What a page knows from its own read. Another person's number is left out, and so is one read earlier than
   * the one shown, unless an answer given on the page changed it.
   */
  report: (known: RosterCount, answered?: boolean) => void;
  /** Reads the number again, whatever its age. */
  refresh: () => void;
}

/** The number, null when somebody else (or nobody) is signed in now, or undefined when there is no answer. */
async function readRosterCount(personId: number): Promise<RosterCount | null | undefined> {
  try {
    const response = await fetch('/api/v3/me/roster-count', { cache: 'no-store', credentials: 'same-origin' });
    if (response.status === 401) return null;
    if (!response.ok) return undefined;
    const known = (await response.json()) as RosterCount;
    return known.personId === personId ? known : null;
  } catch {
    return undefined;
  }
}

/**
 * How many roster requests this person still has to answer (issue 654), or null while that is not known.
 * The pages that read the roster report it. The others ask the server once after they are on screen, and
 * again only when the number is older than COUNT_MAX_AGE_MS. Offline, or when a read fails, the last number
 * stays. It is held in this tab's memory for one person and never kept on the device.
 */
export function useRosterCount(personId: number | null, pathname: string | null): { count: number | null } & RosterCountReports {
  const [known, setKnown] = useState<RosterCount | null>(null);
  const current = useRef({ known: null as RosterCount | null, checkedAt: 0, asked: 0 });

  const show = useCallback((next: RosterCount | null) => {
    current.current.known = next;
    setKnown(next);
  }, []);

  const report = useCallback(
    (next: RosterCount, answered = false) => {
      const now = current.current;
      if (next.personId !== personId) return;
      if (!answered && now.known?.personId === personId && Date.parse(next.readAt) < Date.parse(now.known.readAt)) return;
      // A read still on its way was asked before this answer. Next to another page's read, the later one wins.
      if (answered) now.asked += 1;
      now.checkedAt = Date.now();
      show(next);
    },
    [personId, show],
  );

  const refresh = useCallback(() => {
    if (personId === null || isAppOutdated()) return;
    const now = current.current;
    if (document.hidden || !navigator.onLine) {
      now.checkedAt = OVERDUE;
      return;
    }
    const asked = (now.asked += 1);
    now.checkedAt = Date.now();
    void readRosterCount(personId).then((next) => {
      const shown = current.current.known;
      if (next === undefined || asked !== current.current.asked) return;
      if (next && shown?.personId === personId && Date.parse(next.readAt) < Date.parse(shown.readAt)) return;
      show(next);
    });
  }, [personId, show]);

  useEffect(() => {
    if (personId === null) return;
    const old = () => Date.now() - current.current.checkedAt >= COUNT_MAX_AGE_MS;
    const reports = PAGES_WITH_A_COUNT.includes(pathname ?? '');
    const first = current.current.checkedAt === 0;
    const timer = reports ? undefined : window.setTimeout(() => old() && refresh(), first ? FIRST_READ_WAIT_MS : 0);
    // Roster shows the assignments the number counts, so there the two change together.
    const onReturn = () => {
      if (pathname !== '/roster' && current.current.checkedAt !== 0 && old()) refresh();
    };
    window.addEventListener('focus', onReturn);
    window.addEventListener('online', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('online', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [personId, pathname, refresh]);

  const count = known && known.personId === personId ? known.count : null;
  return useMemo(() => ({ count, report, refresh }), [count, report, refresh]);
}
