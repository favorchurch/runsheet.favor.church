'use client';

import { useEffect } from 'react';
import { useShell } from './ShellContext';

/** Hands the shell the number a page's own roster read gave (issue 654). When that read failed, the shell asks itself. Shows nothing. */
export function RosterCountReport({ personId, count, readAt }: { personId: number; count: Promise<number | null>; readAt: string }) {
  const reports = useShell()?.rosterCount;
  useEffect(() => {
    if (!reports) return;
    let live = true;
    count.then(
      (known) => {
        if (!live) return;
        if (known === null) reports.refresh();
        else reports.report({ personId, count: known, readAt });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [reports, personId, count, readAt]);
  return null;
}
