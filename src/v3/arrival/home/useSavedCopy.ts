'use client';

import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { ConfirmedPerson } from '@/v3/offline/types';
import { useShell } from '@/v3/shell/ShellContext';

/** Who a saved copy may be read and kept for: null until the gate's answer of this load is in. */
export function useConfirmedViewer(): ConfirmedPerson | null {
  const confirmed = useShell()?.confirmed;
  const personId = confirmed?.personId;
  const accessStamp = confirmed?.accessStamp;
  return useMemo(() => (personId && accessStamp ? { personId, accessStamp } : null), [personId, accessStamp]);
}

/**
 * Takes a read's stamp: one that is not what this load confirmed takes every saved copy away until the app
 * is loaded again. `stamp` undefined says no read was made. Call it where the read arrives, so that both
 * are from the same commit.
 */
export function useAccessCheck(stamp: string | null | undefined): void {
  const viewer = useConfirmedViewer();
  const revoke = useShell()?.revoke;
  useLayoutEffect(() => {
    if (viewer && stamp !== undefined && stamp !== viewer.accessStamp) revoke?.(stamp);
  }, [viewer, stamp, revoke]);
}

/**
 * The copy kept on this device for the person the shell confirmed, or null. Nothing is read before
 * that, nothing is carried from one mount to the next, and it is read again when `revision` changes
 * or the tab is looked at again, so a sign-in as someone else in another tab takes it away. A tab that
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
