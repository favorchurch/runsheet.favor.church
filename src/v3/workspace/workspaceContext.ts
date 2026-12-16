'use client';

import { createContext, useContext, useEffect } from 'react';

/**
 * What the route tells the workspace and learns from it without the layers in between (the offline
 * workspace) having to pass it along.
 */

/**
 * Lets the route learn that the order is being rearranged, so the "who changed what" toast of someone
 * else's change waits for Done (SPEC 14.9). The workspace reports through it from wherever it is mounted.
 */
export const ReorderingContext = createContext<((active: boolean) => void) | null>(null);

export function useReportReordering(active: boolean): void {
  const report = useContext(ReorderingContext);
  useEffect(() => {
    report?.(active);
    return () => report?.(false);
  }, [report, active]);
}

/** The signed-in person: first-use hints are shown once for each person (SPEC 14.8). */
export const PersonContext = createContext<number | undefined>(undefined);
export const usePersonId = () => useContext(PersonContext);
