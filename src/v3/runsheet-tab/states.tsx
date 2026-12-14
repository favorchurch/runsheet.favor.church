'use client';

import { ArrowPathIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/v3/shell/PageHeader';
import { Button, Note } from '@/v3/ui';
import { WorkspaceSkeleton } from '@/v3/workspace/states';
import { describeService, type TabService } from './schedule';

/**
 * Loading: the Runsheet tab is the service workspace (SPEC 13.1), so it loads as one: the workspace
 * header without Back, and a timeline skeleton in its final shape. Which service opens is not known yet.
 */
export function RunsheetTabSkeleton() {
  return <WorkspaceSkeleton back={false} />;
}

/** No service today: names the next one when there is one. */
export function NoServiceToday({ next }: { next: Pick<TabService, 'title' | 'dateKey' | 'time'> | null }) {
  return (
    <div className="v3-ws v3-rt">
      <PageHeader title="Runsheet" sub="No service today" />
      <div className="v3-ws-page">
        <div className="v3-ws-empty">
          <p className="v3-ws-empty-t">Nothing is scheduled for today.</p>
          <p>
            This tab shows the runsheet of a service on its day.{' '}
            {next ? `Your next one is ${describeService(next)}.` : 'No later service has a runsheet yet.'}
          </p>
          <Link href="/services" className="v3-btn">
            Browse services
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Rock could not be read: nothing was changed, and trying again is safe. */
export function RunsheetTabError({ onRetry }: { onRetry?: () => void }) {
  const router = useRouter();
  return (
    <div className="v3-ws v3-rt">
      <PageHeader title="Runsheet" />
      <div className="v3-ws-page v3-ws-pad" role="alert">
        <Note tone="bad">
          <b>The runsheet could not be loaded.</b>
          <br />
          Rock did not respond. Nothing was changed.
          <div className="v3-ws-after">
            <Button icon={<ArrowPathIcon aria-hidden="true" className="v3-ic" />} onClick={onRetry ?? (() => router.refresh())}>
              Try again
            </Button>
          </div>
        </Note>
      </div>
    </div>
  );
}
