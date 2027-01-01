'use client';

/* eslint-disable @next/next/no-html-link-for-pages -- /api/auth/* are Auth0 route handlers, not pages */
import {
  ArrowPathIcon,
  EnvelopeIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  SignalSlashIcon,
} from '@heroicons/react/24/outline';
import Image from 'next/image';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrivalShell } from '@/v3/arrival/skeleton/ArrivalShell';
import { isV3Page } from '@/v3/arrival/skeleton/page';
import { clearOfflineData, clearThenSignOut, finishOwedClear } from '@/v3/offline/OfflineSupport';
import { setAppIconCount } from '@/v3/shell/countIcons';
import { endAccess } from '@/v3/shell/readAccess';
import { Button, LiveRegion, Note, PageTitle, RunsheetIcon, RunsheetLockup, SkipLink } from '@/v3/ui';
import { dropKeptTab, keepTab } from './keptTab';
import { loginHref, safeReturnTo } from './returnTo';
import type { SignInProblem } from './signInFlow';

export type SignInState = 'signedOut' | 'failed' | 'ineligible';

/** How long an automatic start may take before the sign-in card replaces the skeleton. */
const AUTO_START_WAIT_MS = 10_000;

const PROBLEM_TEXT: Record<SignInProblem, string> = {
  denied:
    'Your sign-in was refused. Try a different email, or ask your team leader to check the email on your Rock profile.',
  failed: 'Sign-in did not finish. Try again.',
};

export interface SignInScreenProps {
  state: SignInState;
  /** Email of the signed-in account (failed and ineligible). */
  email?: string;
  /** Same-site path to come back to after sign-in. */
  returnTo?: string;
  /** Signed out: open Auth0 once mounted, with no click. */
  autoStart?: boolean;
  /** Signed out: why the last sign-in did not get in. */
  problem?: SignInProblem;
  /** Signed out by choosing to: whatever is still on the device is deleted. */
  signedOut?: boolean;
  /** Collapsed rail state read from the cookie on the server, for the skeleton. */
  railCollapsed?: boolean;
  /** Fixtures only: show the busy, checking or offline state without a click or a real network change. */
  initialOpening?: boolean;
  initialChecking?: boolean;
  /** Fixtures only: the automatic start's skeleton and its time limit, without leaving for the sign-in. */
  initialStarting?: boolean;
  forceOffline?: boolean;
}

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

function SignedInAs({ email }: { email?: string }) {
  if (!email) return null;
  return (
    <p className="v3-signin-who">
      <span>Signed in as</span>
      <b>{email}</b>
    </p>
  );
}

/**
 * Sign-in and access gate (runsheet-login-design-1215 SPEC): one centered column, a white card from 600px,
 * the Favor Church footer alone at the page bottom. States: signed out, opening sign-in, sign-in refused or
 * unfinished, offline, access check failed (retry, checking again) and no access.
 *
 * Issue 624: an automatic start shows the asked page's skeleton instead of the card. The card comes back when
 * the start is offline, takes too long, or is returned to with Back. A tab pressed meanwhile is kept: it opens
 * when that sign-in comes back, or is where the card's own button goes. A page outside V3 (the consent page)
 * has no skeleton and keeps the card, busy.
 */
export function SignInScreen({
  state,
  email,
  returnTo = '/',
  autoStart = false,
  problem,
  signedOut = false,
  railCollapsed = false,
  initialOpening = false,
  initialChecking = false,
  initialStarting = false,
  forceOffline = false,
}: SignInScreenProps) {
  // No read made before this screen counts any more. Set in the commit that shows it.
  useLayoutEffect(() => void endAccess(), []);
  const online = useOnline() && !forceOffline;
  const early = autoStart && state === 'signedOut';
  const [starting, setStarting] = useState(initialStarting || (early && isV3Page(safeReturnTo(returnTo))));
  const [pressed, setPressed] = useState<string | null>(null);
  const [opening, setOpening] = useState(initialOpening || (early && !starting));
  const [checking, setChecking] = useState(initialChecking);
  const cardRef = useRef<HTMLDivElement>(null);
  const shownState = useRef(state);
  const autoStarted = useRef(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Replace, not assign: Back must not land on a page that starts again. The ref keeps it to one start
  // when effects run twice (Strict Mode). Offline does not start, and does not start later either.
  useEffect(() => {
    // A tab kept for an earlier sign-in is not for the one that starts here.
    if (!autoStarted.current) dropKeptTab();
    if (!autoStart && !initialStarting) return;
    if (!autoStarted.current) {
      autoStarted.current = true;
      if (!navigator.onLine) {
        setStarting(false);
        setOpening(false);
        return;
      }
      if (autoStart) window.location.replace(loginHref(returnTo));
    }
    const timer = window.setTimeout(() => {
      setStarting(false);
      setOpening(false);
    }, AUTO_START_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [autoStart, initialStarting, returnTo]);

  useEffect(() => {
    // Nobody is let in here, however the last person left: their number goes from the installed app's icon.
    setAppIconCount(0);
    void (signedOut ? clearOfflineData() : finishOwedClear());
  }, [signedOut]);

  // The connection went while the sign-in was opening: the card says so, and stays when it is back.
  useEffect(() => {
    if (!online) setStarting(false);
  }, [online]);

  // Coming back with the browser's Back button restores this page from the cache: unlock it.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setStarting(false);
      setOpening(false);
    };
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  // A new state replaces the content: drop any busy flag from the old one and put keyboard and screen
  // reader users on the heading. The first render keeps the browser's own focus start, and so does the card
  // that follows the skeleton: the same state, as when the card was there from the start.
  useEffect(() => {
    if (shownState.current === state) return;
    shownState.current = state;
    setOpening(false);
    setChecking(false);
    cardRef.current?.querySelector('h1')?.focus();
  }, [state]);

  const signIn = () => {
    setOpening(true);
    // This sign-in carries the pressed tab itself.
    dropKeptTab();
    window.location.assign(loginHref(pressed ?? returnTo, { fresh: problem === 'denied' }));
  };

  const retry = () => {
    setChecking(true);
    window.location.reload();
  };

  if (starting && state === 'signedOut') {
    return (
      <ArrivalShell
        path={pressed ?? safeReturnTo(returnTo)}
        initialCollapsed={railCollapsed}
        onPress={(path) => {
          keepTab(returnTo, path);
          setPressed(path);
        }}
      />
    );
  }

  const reason = state === 'signedOut' && problem ? PROBLEM_TEXT[problem] : undefined;

  let body;
  if (state === 'failed') {
    body = (
      <>
        <PageTitle tabIndex={-1}>We could not check your access</PageTitle>
        <p className="v3-signin-lead">Rock did not answer when we looked up your teams. Your account is fine.</p>
        <SignedInAs email={email} />
        <div className="v3-signin-actions">
          <Button
            variant="primary"
            wide
            busy={checking}
            busyLabel="Checking again"
            icon={<ArrowPathIcon aria-hidden="true" className="v3-ic-s" />}
            onClick={retry}
          >
            Try again
          </Button>
          <a className="v3-btn v3-btn-wide" href="/api/auth/logout" onClick={clearThenSignOut}>
            Sign out
          </a>
        </div>
      </>
    );
  } else if (state === 'ineligible') {
    body = (
      <>
        <PageTitle tabIndex={-1}>No Runsheet Studio access</PageTitle>
        <p className="v3-signin-lead">
          Your sign-in worked, but this email is not on a Favor Church ministry team in Rock.
        </p>
        <SignedInAs email={email} />
        <Note icon={<InformationCircleIcon aria-hidden="true" className="v3-ic" />}>
          If you serve on a team, ask your team leader to check the email on your Rock profile, then sign in again.
        </Note>
        <div className="v3-signin-actions">
          <a className="v3-btn v3-btn-wide" href="/api/auth/logout" onClick={clearThenSignOut}>
            Sign in with a different email
          </a>
        </div>
      </>
    );
  } else {
    body = (
      <>
        <PageTitle tabIndex={-1}>Sign in</PageTitle>
        <p className="v3-signin-lead">Use your Favor Church Rock account.</p>
        {online ? null : (
          <div role="status">
            <Note tone="warn" icon={<SignalSlashIcon aria-hidden="true" className="v3-ic" />}>
              You are offline. Sign in when you are back online.
            </Note>
          </div>
        )}
        {reason ? (
          <Note tone="warn" icon={<ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />}>
            {reason}
          </Note>
        ) : null}
        <div className="v3-signin-actions">
          <Button variant="primary" wide busy={opening} busyLabel="Opening sign-in" disabled={!online} onClick={signIn}>
            Sign in with Rock
          </Button>
        </div>
        <p className="v3-signin-aside">
          <EnvelopeIcon aria-hidden="true" className="v3-ic-s" />
          <span>We email you a one-time code. No password.</span>
        </p>
      </>
    );
  }

  let announcement = '';
  if (state === 'signedOut' && opening) announcement = 'Opening sign-in';
  else if (state === 'failed' && checking) announcement = 'Checking your access again';
  else if (state === 'signedOut' && !online) announcement = 'You are offline';
  // Filled after mount: a live region announces changes, not what the page arrived with.
  else if (mounted && reason) announcement = reason;

  return (
    <>
      <SkipLink />
      <div className="v3-signin">
        <main id="main" tabIndex={-1} className="v3-signin-main">
          <div ref={cardRef} className="v3-signin-card">
            <div className="v3-signin-brand">
              <RunsheetLockup className="v3-signin-lockup" />
              <RunsheetIcon decorative className="v3-signin-mark" />
            </div>
            {body}
          </div>
        </main>
        <footer className="v3-signin-foot">
          <Image src="/img/favorlogo-black-on-transparent.png" alt="" width={20} height={20} />
          <span>Favor Church</span>
        </footer>
        <LiveRegion>{announcement}</LiveRegion>
      </div>
    </>
  );
}
