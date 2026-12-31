'use client';

import { createContext, Suspense, use, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';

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

/** The access the sections below were read with (AccessGate). Undefined where a page does not say. */
export const ReadWithContext = createContext<string | null | undefined>(undefined);

/**
 * The value to show. A refresh is a transition, in which React keeps the earlier value on screen until the new one is
 * in. With other access than before that would show for a while what may no longer be seen, so the new value is then
 * taken in an update of its own, before the paint: the section goes to its fallback, and keeps what was typed in it.
 */
function useValueOfAccess<T>(value: Streamable<T>): Streamable<T> {
  const access = useContext(ReadWithContext);
  const [taken, setTaken] = useState({ value, access });
  useLayoutEffect(() => {
    setTaken((was) => (was.value === value && was.access === access ? was : { value, access }));
  }, [value, access]);
  return taken.access === access ? value : taken.value;
}

function Resolved<T>({ value, children }: { value: Promise<T>; children: (value: T) => ReactNode }) {
  return <>{children(use(value))}</>;
}

/**
 * One independently loaded section. A value that is already read renders at once; a promise from
 * the server renders `fallback` (the section's MiniLoading) in its own Suspense boundary until it
 * settles, so nothing around it waits. A rejected read goes to the nearest error boundary, as a
 * page that threw did before. After a refresh the earlier value stays until the new one is in, unless it was read with
 * other access.
 */
export function Streamed<T>({
  value: latest,
  fallback,
  children,
}: {
  value: Streamable<T>;
  fallback: ReactNode;
  children: (value: T) => ReactNode;
}) {
  const value = useValueOfAccess(latest);
  if (!isPromise(value)) return <>{children(value)}</>;
  return (
    <Suspense fallback={fallback}>
      <Resolved value={value}>{children}</Resolved>
    </Suspense>
  );
}
