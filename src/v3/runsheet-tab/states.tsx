'use client';

import { ArrowPathIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/v3/shell/PageHeader';
import { Button, Note, VisuallyHidden } from '@/v3/ui';
import { describeService, type TabService } from './schedule';

const SKELETON_ROWS = 7;

/** Loading: the page header and a timeline skeleton in its final shape. */
export function RunsheetTabSkeleton() {
  return (
    <div className="v3-ws v3-rt" aria-busy="true">
      <PageHeader title="Runsheet" sub={<VisuallyHidden>Loading the service for today</VisuallyHidden>} />
      <ul className="v3-ws-sk-list v3-rt-sk" aria-hidden="true">
        {Array.from({ length: SKELETON_ROWS }, (_, index) => (
          <li key={index}>
            <span>
              <span className="v3-ws-sk v3-ws-sk-time" />
              <span className="v3-ws-sk v3-ws-sk-dur" />
            </span>
            <span>
              <span className="v3-ws-sk v3-ws-sk-t" data-row={index % 4} />
              <span className="v3-ws-sk v3-ws-sk-s" data-row={index % 3} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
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
