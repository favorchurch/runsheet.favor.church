'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';

/** A save still running this long after it was sent is said in the Table view's strip (issue 520, S1). */
export const SLOW_SAVE_MS = 3000;

/** The transport, counting the saves still running SLOW_SAVE_MS after each was sent. The typing pause before is not counted. */
export function useSlowSaves(save: FieldSaveTransport): { slow: number; timedSave: FieldSaveTransport } {
  const [slow, setSlow] = useState(0);
  const saveRef = useRef(save);
  saveRef.current = save;
  const timedSave = useCallback<FieldSaveTransport>(async (request) => {
    let counted = false;
    const timer = window.setTimeout(() => {
      counted = true;
      setSlow((n) => n + 1);
    }, SLOW_SAVE_MS);
    try {
      return await saveRef.current(request);
    } finally {
      window.clearTimeout(timer);
      if (counted) setSlow((n) => n - 1);
    }
  }, []);
  return { slow, timedSave };
}

/** True once `active` has held for SLOW_SAVE_MS: the sync of offline changes after reconnecting. */
export function useSlowSync(active: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_SAVE_MS);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [active]);
  return active && slow;
}
