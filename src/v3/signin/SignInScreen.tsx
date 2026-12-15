'use client';

/* eslint-disable @next/next/no-html-link-for-pages -- /api/auth/* are Auth0 route handlers, not pages */
import {
  ArrowPathIcon,
  EnvelopeIcon,
  InformationCircleIcon,
  SignalSlashIcon,
} from '@heroicons/react/24/outline';
import Image from 'next/image';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button, LiveRegion, Note, PageTitle, RunsheetIcon, RunsheetLockup, SkipLink } from '@/v3/ui';
import { loginHref } from './returnTo';

export type SignInState = 'signedOut' | 'failed' | 'ineligible';

export interface SignInScreenProps {
  state: SignInState;
  /** Email of the signed-in account (failed and ineligible). */
  email?: string;
  /** Same-site path to come back to after sign-in. */
  returnTo?: string;
  /** Fixtures only: show the busy, checking or offline state without a click or a real network change. */
  initialOpening?: boolean;
  initialChecking?: boolean;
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
 * the Favor Church footer alone at the page bottom. States: signed out, opening sign-in, offline,
 * access check failed (retry, checking again) and no access.
 */
export function SignInScreen({
  state,
  email,
  returnTo = '/',
  initialOpening = false,
  initialChecking = false,
  forceOffline = false,
}: SignInScreenProps) {
  const online = useOnline() && !forceOffline;
  const [opening, setOpening] = useState(initialOpening);
  const [checking, setChecking] = useState(initialChecking);
  const cardRef = useRef<HTMLDivElement>(null);
  const shownState = useRef(state);

  // Coming back with the browser's Back button restores this page from the cache: unlock it.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) setOpening(false);
    };
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  // A new state replaces the content: drop any busy flag from the old one and put keyboard and screen
  // reader users on the heading. The first render keeps the browser's own focus start.
  useEffect(() => {
    if (shownState.current === state) return;
    shownState.current = state;
    setOpening(false);
    setChecking(false);
    cardRef.current?.querySelector('h1')?.focus();
  }, [state]);

  const signIn = () => {
    setOpening(true);
    window.location.assign(loginHref(returnTo));
  };

  const retry = () => {
    setChecking(true);
    window.location.reload();
  };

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
          <a className="v3-btn v3-btn-wide" href="/api/auth/logout">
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
          <a className="v3-btn v3-btn-wide" href="/api/auth/logout">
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
