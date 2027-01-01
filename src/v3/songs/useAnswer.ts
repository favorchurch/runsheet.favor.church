'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * One read, asked once: React strict mode's second run of the effect takes the same promise. A new
 * `attempt` asks again, and so does the next time it is wanted after a failure.
 *
 * Returns undefined while it is read, and null when the call itself failed.
 */
export function useAnswer<T extends { ok: boolean }>(load: (() => Promise<T>) | null, attempt: number | string = 0): T | null | undefined {
  const asked = useRef<{ attempt: number | string; answer: Promise<T> } | null>(null);
  const [got, setGot] = useState<{ attempt: number | string; value: T | null }>();
  const wanted = load !== null;

  useEffect(() => {
    if (!load) return;
    if (asked.current?.attempt !== attempt) {
      asked.current = { attempt, answer: load() };
      // Asked anew: a failure from before is not the answer.
      setGot(undefined);
    }
    const mine = asked.current;
    let live = true;
    const take = (value: T | null) => {
      if (!value?.ok && asked.current === mine) asked.current = null;
      if (live) setGot({ attempt, value });
    };
    mine.answer.then(take, () => take(null));
    return () => {
      live = false;
    };
    // The loader's identity is not a reason to read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, attempt]);

  return got?.attempt === attempt ? got.value : undefined;
}
