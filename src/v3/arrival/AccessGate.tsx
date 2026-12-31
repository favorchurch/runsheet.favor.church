'use client';

import { usePathname } from 'next/navigation';
import { Fragment, type ReactNode } from 'react';
import { useAccessCheck, useConfirmedViewer, useRefusedRead } from './home/useSavedCopy';
import { ReadWithContext } from '@/v3/ui/Streamed';
import { ArrivalSkeleton } from './skeleton/ArrivalSkeleton';
import { arrivalPage } from './skeleton/page';

/** What shows in place of a refused read: the shapes of the page at this address. */
export function RefusedShapes() {
  return <ArrivalSkeleton path={arrivalPage(usePathname() ?? '/')} />;
}

export interface PageRead {
  /** viewerStamp of the request that read the page. */
  stamp?: string | null;
  /** ISO time of the read, which tells it from the next one. */
  readAt?: string;
}

/**
 * Around a page that keeps no copy on the device (Services, Roster): a read with another stamp than the newest one
 * is refused (issue 647). A refresh keeps the page, with what is typed in it, for the same person, also when their
 * access changed: what the earlier access listed then gives way to the loading lines at once (Streamed). For another
 * person it starts afresh.
 */
export function AccessGate({ stamp, readAt, children }: PageRead & { children: ReactNode }) {
  useAccessCheck(stamp, readAt);
  const person = useConfirmedViewer()?.personId;
  if (useRefusedRead(stamp, readAt)) return <RefusedShapes />;
  return (
    <ReadWithContext.Provider value={stamp}>
      <Fragment key={person ?? stamp ?? ''}>{children}</Fragment>
    </ReadWithContext.Provider>
  );
}
