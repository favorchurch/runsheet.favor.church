'use client';

import { useEffect, useMemo, useState } from 'react';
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
 * The copy kept on this device for the person the shell confirmed, or null. Nothing is read before
 * that, nothing is carried from one mount to the next, and it is read again when `revision` changes
 * or the tab is looked at again, so a sign-in as someone else in another tab takes it away.
 * `load` must keep its identity between renders.
 */
export function useSavedCopy<T>(
  load: (person: ConfirmedPerson) => Promise<T | null>,
  { enabled = true, revision }: { enabled?: boolean; revision?: unknown } = {},
): T | null {
  const viewer = useConfirmedViewer();
  const person = enabled ? viewer : null;
  const [read, setRead] = useState<{ person: ConfirmedPerson; load: typeof load; copy: T | null } | null>(null);
  const [looks, setLooks] = useState(0);

  useEffect(() => {
    const look = () => {
      if (document.visibilityState !== 'hidden') setLooks((n) => n + 1);
    };
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.removeEventListener('focus', look);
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
