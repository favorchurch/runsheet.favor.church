'use client';

import { Suspense, use, useEffect, useState, type ReactNode } from 'react';

/** A value a page may hand over already read, or as the read still in flight. */
export type Streamable<T> = T | Promise<T>;

function isPromise<T>(value: Streamable<T>): value is Promise<T> {
  return typeof value === 'object' && value !== null && typeof (value as { then?: unknown }).then === 'function';
}

/** Whether a streamed value has settled (resolved or failed), for a control that must wait for it. */
export function useSettled<T>(value: Streamable<T>): boolean {
  const [settled, setSettled] = useState(!isPromise(value));
  useEffect(() => {
    if (!isPromise(value)) {
      setSettled(true);
      return;
    }
    let live = true;
    const done = () => {
      if (live) setSettled(true);
    };
    value.then(done, done);
    return () => {
      live = false;
    };
  }, [value]);
  return settled;
}

function Resolved<T>({ value, children }: { value: Promise<T>; children: (value: T) => ReactNode }) {
  return <>{children(use(value))}</>;
}

/**
 * One independently loaded section. A value that is already read renders at once; a promise from
 * the server renders `fallback` (the section's MiniLoading) in its own Suspense boundary until it
 * settles, so nothing around it waits. A rejected read goes to the nearest error boundary, as a
 * page that threw did before.
 */
export function Streamed<T>({
  value,
  fallback,
  children,
}: {
  value: Streamable<T>;
  fallback: ReactNode;
  children: (value: T) => ReactNode;
}) {
  if (!isPromise(value)) return <>{children(value)}</>;
  return (
    <Suspense fallback={fallback}>
      <Resolved value={value}>{children}</Resolved>
    </Suspense>
  );
}
