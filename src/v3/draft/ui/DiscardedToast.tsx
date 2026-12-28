'use client';

import { useEffect, useRef } from 'react';
import { Toast } from '@/v3/ui';
import { discardedText } from './words';

/** How long Undo is offered. */
export const UNDO_TOAST_MS = 10_000;

/**
 * Cancel drops the draft at once and offers it back (issue 542). Give it a new `key` for each discard, so
 * each one gets its full time.
 */
export function DiscardedToast({
  count,
  activity,
  text,
  onUndo,
  onExpire,
}: {
  count: number;
  activity?: string;
  /** Its own words, for something that is no activity and no Table. */
  text?: string;
  onUndo: () => void;
  /** The offer is over: the host removes the toast. */
  onExpire: () => void;
}) {
  const expire = useRef(onExpire);
  expire.current = onExpire;
  useEffect(() => {
    const timer = setTimeout(() => expire.current(), UNDO_TOAST_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Toast
      action={
        <button type="button" className="v3-dt-undo" onClick={onUndo}>
          Undo
        </button>
      }
    >
      {text ?? discardedText(count, activity)}
    </Toast>
  );
}
