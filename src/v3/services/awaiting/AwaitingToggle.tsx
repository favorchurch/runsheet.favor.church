'use client';

import { useEffect, useState } from 'react';
import { awaitingCookie, awaitingShownIn } from './preference';

/** The choice as the server read it, then as the device has it: a page kept from before may be older than it. */
export function useAwaitingShown(initial: boolean): [boolean, (shown: boolean) => void] {
  const [shown, setShown] = useState(initial);
  useEffect(() => setShown(awaitingShownIn(document.cookie)), []);
  return [
    shown,
    (next) => {
      document.cookie = awaitingCookie(next);
      setShown(next);
    },
  ];
}

/** Issue 625: shows or hides every event without a runsheet. The whole line is the switch. */
export function AwaitingToggle({ shown, count, onChange }: { shown: boolean; count: number; onChange: (shown: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={shown} className="v3-aw-sw" onClick={() => onChange(!shown)}>
      <span className="v3-aw-track" aria-hidden="true" />
      <span>Show without a runsheet</span>
      <span className="v3-aw-n">{count}</span>
    </button>
  );
}
