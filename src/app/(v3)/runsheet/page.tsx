import type { Metadata } from 'next';
import { Suspense } from 'react';
import '@/v3/workspace/workspace.css';
import '@/v3/actions/actions.css';
// The Table and the editor: asked for later, they come after a quick press and the Table shows without them (issue 802).
import '@/v3/editor/styles';
import { RunsheetTabContent, type RunsheetTabSearchParams } from '@/v3/runsheet-tab/RunsheetTabContent';
import { RunsheetTabSkeleton } from '@/v3/runsheet-tab/states';
import { requireV3User } from '@/v3/signin/gate';

export const metadata: Metadata = { title: 'Runsheet' };

// Access, the clock and the plan are read per request, never from a build-time snapshot.
export const dynamic = 'force-dynamic';
// A draft's Save stops itself after 40 seconds (runsheet 542): the host must not cut it off first.
export const maxDuration = 60;

/**
 * The Runsheet tab: today's service for the person's campus in the same workspace a service link
 * opens, without Back (SPEC 13.1). The gate runs first and decides who may read anything. The
 * workspace has one section, the service itself, so it streams in behind the same header and
 * timeline skeleton loading.tsx shows as the first frame of the tap (SPEC 14.3 C13).
 */
export default async function RunsheetTabPage({ searchParams }: { searchParams: Promise<RunsheetTabSearchParams> }) {
  // Before the session is read, as in the layout.
  const readAt = new Date().toISOString();
  const user = await requireV3User('/runsheet');
  return (
    <Suspense fallback={<RunsheetTabSkeleton />}>
      <RunsheetTabContent readAt={readAt} user={user} searchParams={searchParams} />
    </Suspense>
  );
}
