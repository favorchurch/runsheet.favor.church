'use client';

import { useEffect } from 'react';

/**
 * The page this tab showed before the current one, in this app (issue 342, F5). The header's back
 * arrow goes back one history step when it would land on that page anyway, so the two Backs agree
 * and the page comes back where it was, instead of a fresh copy being pushed on top.
 */
let current: string | null = null;
let previous: string | null = null;

/** Records a page change (paths only). */
export function recordPath(path: string): void {
  if (path === current) return;
  previous = current;
  current = path;
}

/** The path of the page before this one, or null when this tab arrived here first. */
export function previousPath(): string | null {
  return previous;
}

/** Test seam. */
export function resetNavTrail(): void {
  current = null;
  previous = null;
}

/** Keeps the trail in step with the shell's path. */
export function useNavTrail(pathname: string | null): void {
  useEffect(() => {
    if (pathname) recordPath(pathname);
  }, [pathname]);
}
