'use client';

import { ArrowPathIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useRouter } from 'next/navigation';
import { useEffect, useTransition } from 'react';
import { PageHeader } from '@/v3/shell/PageHeader';
import { Button } from '@/v3/ui';
import { reportActionError } from './appUpdate';
import { StatusScreen } from './StatusScreen';

export interface RouteErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/** Matches the digest Vercel logs next to the server error, so a report can be traced. */
function ErrorCode({ digest }: { digest?: string }) {
  return digest ? <p className="v3-muted">Error code {digest}</p> : null;
}

/** A page failed to load inside the app shell: the navigation stays usable. */
export function PageErrorView({ digest, busy = false, onRetry }: { digest?: string; busy?: boolean; onRetry: () => void }) {
  return (
    <>
      <PageHeader title="Something went wrong" />
      <div className="v3-page">
        <div className="v3-note v3-note-bad v3-recovery-note" role="alert">
          <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />
          <div>
            <b>This page could not be loaded.</b>
            <p>Try again. If it keeps happening, open another page from the menu.</p>
            <ErrorCode digest={digest} />
            <Button
              className="v3-recovery-retry"
              busy={busy}
              busyLabel="Trying again"
              icon={<ArrowPathIcon aria-hidden="true" className="v3-ic" />}
              onClick={onRetry}
            >
              Try again
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

export function PageError({ error, reset }: RouteErrorProps) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();

  useEffect(() => {
    reportActionError(error);
  }, [error]);

  // reset() alone renders the failed server payload again; refresh() asks the server for a new one.
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  return <PageErrorView digest={error.digest} busy={busy} onRetry={retry} />;
}

/** The failure is above the app shell (the layout itself), so only a reload can recover. */
export function AppErrorScreen({ digest, onReload }: { digest?: string; onReload: () => void }) {
  return (
    <StatusScreen title="Something went wrong" lead="Runsheet Studio could not be loaded. Reload to try again.">
      <Button
        variant="primary"
        wide
        icon={<ArrowPathIcon aria-hidden="true" className="v3-ic-s" />}
        onClick={onReload}
      >
        Reload
      </Button>
      <ErrorCode digest={digest} />
    </StatusScreen>
  );
}
