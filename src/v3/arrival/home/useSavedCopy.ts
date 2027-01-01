'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ConfirmedPerson } from '@/v3/offline/types';
import { CLOCKS_DIFFER_MS, isOfAnother, isRefused } from '@/v3/shell/readAccess';
import { useShell } from '@/v3/shell/ShellContext';
import { useAsk } from '@/v3/shell/useAsk';
import { useOnline } from '@/v3/workspace/useOnline';

/** Who a saved copy may be read and kept for: null until the gate's answer of this load is in. */
export function useConfirmedViewer(): ConfirmedPerson | null {
  const confirmed = useShell()?.confirmed;
  const personId = confirmed?.personId;
  const accessStamp = confirmed?.accessStamp;
  return useMemo(() => (personId && accessStamp ? { personId, accessStamp } : null), [personId, accessStamp]);
}

/**
 * Takes a read's stamp and time: one that is not what this load confirmed takes every saved copy away until the app
 * is loaded again. A load that confirmed nobody (the offline page) goes by its reads alone. `stamp` undefined
 * says no read was made. Call it where the read arrives, so that both are from the same commit.
 */
export function useAccessCheck(stamp: string | null | undefined, readAt: string | undefined): void {
  const revoke = useShell()?.revoke;
  useLayoutEffect(() => {
    if (stamp !== undefined) revoke?.(stamp, readAt);
  }, [stamp, readAt, revoke]);
}

/**
 * Whether a read may not be shown: it has another stamp than the newest read, and is not newer or is of another
 * person (readAccess.ts).
 * `stamp` undefined says no read was made.
 */
export function useRefused(stamp: string | null | undefined, readAt: string | undefined): boolean {
  const shell = useShell();
  return stamp !== undefined && shell !== null && (isRefused(shell, stamp, readAt) || isOfAnother(shell, stamp));
}

/**
 * useRefused, for the one place that holds a page's read. A refused read leaves the loading shapes, so the server
 * is asked once who is here now. A question that a tap took the place of is asked again. An answer that is refused
 * too was read at nearly the same time as the newest read, or by a slow clock: it is asked again a moment later,
 * which ends once the time of the newest read has passed. Offline, a refresh would leave the app, so it waits for
 * the connection. After ACCESS_ENDED no page is mounted, and the shell loads the app instead (AppShell).
 * `active` is false while the page is not on screen. `newest` is the time of the last read handed over, for a
 * caller that renders it one commit later: until then nothing is asked.
 */
export function useRefusedRead(stamp: string | null | undefined, readAt: string | undefined, active = true, newest?: { current: string | undefined }): boolean {
  const refused = useRefused(stamp, readAt);
  // A newer read for another person ends the document (takeRead), so nobody is asked.
  const shell = useShell();
  const another = stamp !== undefined && shell !== null && isOfAnother(shell, stamp) && !isRefused(shell, stamp, readAt);
  const { ask, dropped } = useAsk(useRouter());
  const online = useOnline();
  const asked = useRef<{ readAt?: string; address: string; dropped: number } | null>(null);
  useEffect(() => {
    if (newest && newest.current !== readAt) return;
    if (!active || !refused) {
      asked.current = null;
      return;
    }
    if (!online || another) return;
    // The same page with another query keeps this mounted, and its read is no answer to what was asked.
    const address = window.location.pathname + window.location.search;
    const was = asked.current?.address === address ? asked.current : null;
    if (was?.readAt === readAt && was?.dropped === dropped) return;
    const put = () => {
      asked.current = { readAt, address, dropped };
      ask();
    };
    if (!was || was.readAt === readAt) return put();
    const timer = setTimeout(put, 2 * CLOCKS_DIFFER_MS);
    return () => clearTimeout(timer);
  }, [active, readAt, refused, another, online, ask, dropped, newest]);
  return refused;
}

/**
 * The copy kept on this device for the person the shell confirmed, or null. Nothing is read before
 * that, nothing is carried from one mount to the next, and it is read again when `revision` changes
 * or the tab is looked at again, so a device that belongs to someone else by then gives none. A tab that
 * is hidden or left holds no copy, so none is on screen when it comes back.
 * `load` must keep its identity between renders.
 */
export function useSavedCopy<T>(
  load: (person: ConfirmedPerson) => Promise<T | null>,
  { enabled = true, revision }: { enabled?: boolean; revision?: unknown } = {},
): T | null {
  const viewer = useConfirmedViewer();
  const revoked = useShell()?.revokedBy !== undefined;
  const [away, setAway] = useState(false);
  const person = enabled && !away && !revoked ? viewer : null;
  const [read, setRead] = useState<{ person: ConfirmedPerson; load: typeof load; copy: T | null } | null>(null);
  const [looks, setLooks] = useState(0);

  useEffect(() => {
    const leave = () => setAway(true);
    const look = () => {
      if (document.visibilityState === 'hidden') return leave();
      setAway(false);
      setLooks((n) => n + 1);
    };
    window.addEventListener('focus', look);
    window.addEventListener('pageshow', look);
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.removeEventListener('focus', look);
      window.removeEventListener('pageshow', look);
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);

  useEffect(() => {
    if (!person) {
      setRead(null);
      return;
    }
    let live = true;
    const done = (copy: T | null) => {
      if (live) setRead({ person, load, copy });
    };
    load(person).then(done, () => done(null));
    return () => {
      live = false;
    };
  }, [person, load, revision, looks]);

  return person && read?.person === person && read.load === load ? read.copy : null;
}
