'use client';

import { ArrowLeftIcon, ArrowPathIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { PageHeader } from '@/v3/shell/PageHeader';
import { Button, Note, VisuallyHidden } from '@/v3/ui';

const SKELETON_ROWS = 7;

export function BackLink({ href = '/services' }: { href?: string }) {
  return (
    <Link href={href} className="v3-btn v3-btn-icon" aria-label="Back to Services" title="Back to Services">
      <ArrowLeftIcon aria-hidden="true" className="v3-ic" />
    </Link>
  );
}

/**
 * Loading: the service header and a timeline skeleton in its final shape (M33, R6-P19). The Runsheet
 * tab has no Back (SPEC 13.1).
 */
export function WorkspaceSkeleton({ title, sub, back = true }: { title?: ReactNode; sub?: ReactNode; back?: boolean }) {
  return (
    <div className="v3-ws" aria-busy="true">
      <header className="v3-svc-top v3-ws-top">
        <div className={back ? 'v3-svc-bar' : 'v3-svc-bar v3-ws-tab'}>
          {back ? <BackLink /> : null}
          <div className="v3-svc-ttl">
            {title ? (
              <h1>{title}</h1>
            ) : (
              <h1>
                <VisuallyHidden>Loading the runsheet</VisuallyHidden>
                <span className="v3-ws-sk v3-ws-sk-title" aria-hidden="true" />
              </h1>
            )}
            {sub ? <p className="v3-svc-sub v3-ws-sub">{sub}</p> : null}
          </div>
        </div>
      </header>
      <div className="v3-ws-page">
        <ul className="v3-ws-sk-list" aria-hidden="true">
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
    </div>
  );
}

/** The plan could not be read: nothing was changed, and trying again is safe. */
export function WorkspaceError({ onRetry }: { onRetry?: () => void }) {
  const router = useRouter();
  return (
    <div className="v3-ws">
      <header className="v3-svc-top v3-ws-top">
        <div className="v3-svc-bar">
          <BackLink />
          <div className="v3-svc-ttl">
            <h1>Runsheet</h1>
          </div>
        </div>
      </header>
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

/**
 * No access (M36). The server decides and never says which team a runsheet belongs to, so the
 * copy is the same for another campus, Kids, Grow or a runsheet that no longer exists.
 */
export function WorkspaceNoAccess() {
  return (
    <>
      <PageHeader title="No access" />
      <div className="v3-ws-page">
        <div className="v3-ws-empty">
          <p className="v3-ws-empty-t">You do not have access to this runsheet.</p>
          <p>It belongs to another campus or team. Access follows your Rock groups.</p>
          <Link href="/services" className="v3-btn">
            <ArrowLeftIcon aria-hidden="true" className="v3-ic" />
            Back to Services
          </Link>
        </div>
      </div>
    </>
  );
}
