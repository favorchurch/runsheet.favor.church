'use client';

import { RunsheetTabSkeleton } from '@/v3/runsheet-tab/states';
import { PageSkeleton } from '@/v3/shell/PageSkeleton';
import { WorkspaceSkeleton } from '@/v3/workspace/states';
import { HomeSkeleton } from './HomeSkeleton';
import { ServicesSkeleton } from './ServicesSkeleton';

/** The skeleton of the page at this address. An address with no skeleton of its own gets plain rows. */
export function ArrivalSkeleton({ path, backHref }: { path: string; backHref?: string }) {
  if (path === '/') return <HomeSkeleton />;
  if (path === '/services') return <ServicesSkeleton />;
  // The line the Roster page and its own loading state show.
  if (path === '/roster') return <PageSkeleton title="Roster" sub="Your Rock roster assignments" />;
  if (path === '/songs') return <PageSkeleton title="Songs" sub="One library for every campus" />;
  if (path === '/runsheet') return <RunsheetTabSkeleton />;
  if (path.startsWith('/services/')) return <WorkspaceSkeleton backHref={backHref} />;
  return <PageSkeleton title="Runsheet Studio" />;
}
