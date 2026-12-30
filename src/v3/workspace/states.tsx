'use client';

import { ArrowLeftIcon, ArrowPathIcon, ListBulletIcon, TableCellsIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { SIGNED_OUT_MESSAGE } from '@/lib/signedOut';
import { backTarget, markHistoryStep, openedFromHome } from '@/v3/home/homeReturn';
import { compareToReturnTo, readCompareReturn, subscribeAddress, type CompareReturn } from './compareReturn';
import { previousPath } from '@/v3/shell/navTrail';
import { openOverlayCount } from '@/v3/ui/overlayHistory';
import { PageHeader } from '@/v3/shell/PageHeader';
import { useShell } from '@/v3/shell/ShellContext';
import { SigningIn } from '@/v3/shell/SigningIn';
import { signInHref } from '@/v3/signin/returnTo';
import { Button, Note, VisuallyHidden } from '@/v3/ui';

const SKELETON_ROWS = 7;

/** Back to compare: the label and name of the Back arrow in a service opened from compare (issue 330). */
export const BACK_TO_COMPARE = 'Back to compare';

const noAddress = () => () => undefined;
const currentAddress = () => window.location.pathname + window.location.search;

/**
 * The compare this service was opened from, while this tab remembers it (issue 330). Read from the
 * address after mount, and again on every Back, Forward and step the workspace makes.
 */
export function useCompareBack(channelId: number | undefined): CompareReturn | null {
  const key = useSyncExternalStore(
    channelId === undefined ? noAddress : subscribeAddress,
    () => (channelId === undefined ? null : (compareToReturnTo(channelId)?.key ?? null)),
    () => null,
  );
  return useMemo(() => (key ? readCompareReturn(key) : null), [key]);
}

/** Whether the address says this runsheet was opened from Home. Read after mount, so it is never a hydration mismatch. */
function useOpenedFromHome(): boolean {
  const [fromHome, setFromHome] = useState(false);
  useEffect(() => {
    setFromHome(openedFromHome(new URLSearchParams(window.location.search).get('from')));
  }, []);
  return fromHome;
}

/** A plain tap on Back to Home marks the step; a new-tab or new-window click leaves this page's Home alone. */
function markOnPlainClick(event: MouseEvent<HTMLAnchorElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  markHistoryStep();
}

/**
 * Back from a service runsheet: to Home when it was opened from a Home card (the card's link carries
 * ?from=home), otherwise to Services. The route passes `href` when it already read the address on the
 * server; the loading and error states read it here. Going back to Home marks the step so Home puts
 * the card's scroll and focus back, as the browser's Back would.
 *
 * Issue 330: a service opened from compare (its `channelId` given) goes back one history step instead,
 * exactly as the browser's Back does, and says "Back to compare". Its link is the compare's own address,
 * so a new-tab click still opens that service.
 */
/** One page back, past the entries of any editor or sheet open on this page (issue 342 review S1). */
function stepBack() {
  const open = openOverlayCount();
  if (open === 0) window.history.back();
  else window.history.go(-(1 + open));
}

export function BackLink({ href, channelId }: { href?: string; channelId?: number }) {
  const fromAddress = useOpenedFromHome();
  const toCompare = useCompareBack(channelId);
  const target = backTarget(href === undefined ? fromAddress : href === '/');
  const toHome = target.href === '/';
  if (toCompare) {
    return (
      <a
        href={toCompare.href}
        className="v3-btn v3-btn-icon"
        aria-label={BACK_TO_COMPARE}
        title={BACK_TO_COMPARE}
        onClick={(event) => {
          if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          stepBack();
        }}
      >
        <ArrowLeftIcon aria-hidden="true" className="v3-ic" />
      </a>
    );
  }
  return (
    <Link
      href={href ?? target.href}
      className="v3-btn v3-btn-icon"
      aria-label={target.label}
      title={target.label}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (toHome) markHistoryStep();
        // Issue 342 F5: arrived from that very page in this tab: go back one step, as the browser's
        // Back does, so the page returns where it was and no copy of it is pushed on top.
        const path = new URL(href ?? target.href, window.location.href).pathname;
        if (previousPath() === path) {
          event.preventDefault();
          stepBack();
        }
      }}
    >
      <ArrowLeftIcon aria-hidden="true" className="v3-ic" />
    </Link>
  );
}

/**
 * Loading: the service header and a timeline skeleton in its final shape (M33, R6-P19). The Runsheet
 * tab has no Back (SPEC 13.1). Issue 330: at 900 and up the second header bar keeps its height and shows
 * only the layout icons, wide rows get a third bar for the notes column, and from 1180 the right column
 * shows a skeleton block (unless this device keeps it collapsed). Issue 624: under 900 the second header bar is
 * there too, as the fresh and the saved runsheet have it. While nobody is confirmed yet the header says
 * "Signing in" under 900 and the layout icons are grey shapes. Above the rows are shapes of what
 * everyone's runsheet has there (Key roles under 1180, the prep start, the wide rows' column names), so the
 * rows start where they will.
 */
export function WorkspaceSkeleton({ title, sub, back = true, backHref }: { title?: ReactNode; sub?: ReactNode; back?: boolean; backHref?: string }) {
  const pending = useShell()?.user.pending;
  return (
    <div className="v3-ws" aria-busy="true">
      <header className="v3-svc-top v3-ws-top">
        <div className={back ? 'v3-svc-bar' : 'v3-svc-bar v3-ws-tab'}>
          {back ? <BackLink href={backHref} /> : null}
          <div className="v3-svc-ttl v3-ws-sk-ttl">
            {title ? (
              <h1>{title}</h1>
            ) : (
              <h1>
                <VisuallyHidden>Loading the runsheet</VisuallyHidden>
                <span className="v3-ws-sk v3-ws-sk-title" aria-hidden="true" />
              </h1>
            )}
            {sub ? (
              <p className="v3-svc-sub v3-ws-sub">{sub}</p>
            ) : pending ? (
              <p className="v3-svc-sub" aria-hidden="true">
                <span className="v3-ws-sk v3-ws-sk-sub" />
              </p>
            ) : null}
          </div>
          {pending ? <SigningIn /> : null}
          <div className="v3-wsbar v3-ws-sk-bar" aria-hidden="true">
            {/* Under 900 the bar holds one shape: what it will hold depends on who is let in. */}
            <span className="v3-ws-sk v3-ws-sk-tools" />
            <span className="v3-wsbar-gap" />
            <span className="v3-wsbar-lay">
              {[ListBulletIcon, TableCellsIcon].map((Icon, index) => (
                <span className="v3-wsbar-li" key={index}>
                  {pending ? <span className="v3-ws-sk v3-ws-sk-ic" /> : <Icon className="v3-ic" />}
                </span>
              ))}
            </span>
          </div>
        </div>
      </header>
      <div className="v3-svc-body v3-ws-body v3-ws-sk-body">
        <section className="v3-ws-tl">
          <div className="v3-ws-inline v3-ws-sk-disc" aria-hidden="true">
            <span className="v3-ws-sk v3-ws-sk-line" />
          </div>
          <div className="v3-prep" aria-hidden="true">
            <span className="v3-ws-sk v3-ws-sk-line" />
          </div>
          <div className="v3-ws-cols" aria-hidden="true">
            {[0, 1, 2].map((column) => (
              <span key={column}>
                {/* The space keeps the line's own height. */}
                <span className="v3-ws-sk v3-ws-sk-col">&nbsp;</span>
              </span>
            ))}
          </div>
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
                <span className="v3-ws-sk-n">
                  <span className="v3-ws-sk v3-ws-sk-t" data-row={index % 3} />
                </span>
              </li>
            ))}
          </ul>
        </section>
        <aside className="v3-svc-side v3-ws-side v3-ws-sk-side" aria-hidden="true">
          <div className="v3-ctx">
            <span className="v3-ws-sk v3-ws-sk-t" />
            <span className="v3-ws-sk v3-ws-sk-s" />
            <span className="v3-ws-sk v3-ws-sk-s" data-row={1} />
            <span className="v3-ws-sk v3-ws-sk-s" data-row={2} />
          </div>
        </aside>
      </div>
    </div>
  );
}

/** The plan could not be read: nothing was changed, and trying again is safe. */
export function WorkspaceError({ onRetry, fromHome }: { onRetry?: () => void; fromHome?: boolean }) {
  const router = useRouter();
  return (
    <div className="v3-ws">
      <header className="v3-svc-top v3-ws-top">
        <div className="v3-svc-bar">
          <BackLink href={fromHome ? '/' : undefined} />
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
export function WorkspaceNoAccess({ fromHome }: { fromHome?: boolean } = {}) {
  // The route passes what it read on the server; other callers read the address after mount.
  const fromAddress = useOpenedFromHome();
  const back = backTarget(fromHome || fromAddress);
  return (
    <>
      <PageHeader title="No access" />
      <div className="v3-ws-page">
        <div className="v3-ws-empty">
          <p className="v3-ws-empty-t">You do not have access to this runsheet.</p>
          <p>It belongs to another campus or team. Access follows your Rock groups.</p>
          <Link href={back.href} className="v3-btn" onClick={back.href === '/' ? markOnPlainClick : undefined}>
            <ArrowLeftIcon aria-hidden="true" className="v3-ic" />
            {back.label}
          </Link>
        </div>
      </div>
    </>
  );
}

/**
 * The sign-in ended while a runsheet was open. The page read that follows leads to sign-in by itself; this stands
 * until then, and stays when that read is lost. Only ever rendered in the browser.
 */
export function WorkspaceSignedOut() {
  // Not read once at the first render: a page opened with a tap renders before the address is its own.
  const here = useSyncExternalStore(subscribeAddress, currentAddress, currentAddress);
  return (
    <>
      <PageHeader title="Signed out" />
      <div className="v3-ws-page">
        <div className="v3-ws-empty">
          <p className="v3-ws-empty-t">{SIGNED_OUT_MESSAGE}</p>
          <a href={signInHref(here)} className="v3-btn">
            Sign in
          </a>
        </div>
      </div>
    </>
  );
}
