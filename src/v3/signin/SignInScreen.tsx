'use client';

/* eslint-disable @next/next/no-html-link-for-pages -- /api/auth/* are Auth0 route handlers, not pages */
import { ArrowPathIcon, InformationCircleIcon, SignalSlashIcon } from '@heroicons/react/24/outline';
import Image from 'next/image';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Button, Note, PageTitle, RunsheetLockup, SkipLink } from '@/v3/ui';
import { loginHref } from './returnTo';

export type SignInState = 'signedOut' | 'failed' | 'ineligible';

export interface SignInScreenProps {
  state: SignInState;
  /** Email of the signed-in account (failed and ineligible). */
  email?: string;
  /** Same-site path to come back to after sign-in. */
  returnTo?: string;
  /** Fixtures only: show the busy or offline state without a click or a real network change. */
  initialOpening?: boolean;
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
    <p className="v3-small v3-muted">
      Signed in as <span className="v3-signin-email">{email}</span>
    </p>
  );
}

/**
 * Sign-in and access gate (SPEC section 5, renders M43 to M45 and D15): a sage brand panel with the
 * "Runsheet Studio" lockup and one action. States: signed out, opening sign-in, offline, access
 * check failed (retry) and no access.
 */
export function SignInScreen({
  state,
  email,
  returnTo = '/',
  initialOpening = false,
  forceOffline = false,
}: SignInScreenProps) {
  const online = useOnline() && !forceOffline;
  const [opening, setOpening] = useState(initialOpening);

  // Coming back with the browser's Back button restores this page from the cache: unlock it.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) setOpening(false);
    };
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  const signIn = () => {
    setOpening(true);
    window.location.assign(loginHref(returnTo));
  };

  let body;
  if (state === 'failed') {
    body = (
      <>
        <PageTitle>We could not check your access</PageTitle>
        <p className="v3-signin-lead">
          You are signed in, but Rock did not answer when we looked up your teams. Nothing is wrong with your
          account.
        </p>
        <SignedInAs email={email} />
        <Button
          variant="primary"
          wide
          icon={<ArrowPathIcon aria-hidden="true" className="v3-ic" />}
          onClick={() => window.location.reload()}
        >
          Try again
        </Button>
        <a className="v3-btn v3-btn-wide" href="/api/auth/logout">
          Sign out
        </a>
      </>
    );
  } else if (state === 'ineligible') {
    body = (
      <>
        <PageTitle>This account has no Runsheet Studio access</PageTitle>
        <p className="v3-signin-lead">
          Runsheet Studio is for people on a Favor Church ministry team. Your sign-in worked, but this email is not on a team
          in Rock.
        </p>
        <SignedInAs email={email} />
        <Note icon={<InformationCircleIcon aria-hidden="true" className="v3-ic" />}>
          If you serve on a team, ask your team leader to check the email on your Rock profile, then sign in again.
        </Note>
        <a className="v3-btn v3-btn-wide" href="/api/auth/logout">
          Sign in with a different email
        </a>
      </>
    );
  } else {
    body = (
      <>
        <PageTitle>Sign in</PageTitle>
        <p className="v3-signin-lead">Use your Rock account. It is the same sign-in as other Favor Church apps.</p>
        {online ? null : (
          <div role="status">
            <Note tone="warn" icon={<SignalSlashIcon aria-hidden="true" className="v3-ic" />}>
              You are offline. Signing in needs a connection.
            </Note>
          </div>
        )}
        <Button variant="primary" wide busy={opening} busyLabel="Opening sign-in" disabled={!online} onClick={signIn}>
          Sign in with Rock
        </Button>
        <p className="v3-small v3-muted">
          You get a one-time code at the email on your Rock profile. No password to remember.
        </p>
      </>
    );
  }

  return (
    <>
      <SkipLink />
      <div className="v3-signin">
        <div className="v3-signin-brand">
          <RunsheetLockup className="v3-signin-logo" />
          <p className="v3-signin-tag">Service plans and serving schedules for Favor Church.</p>
        </div>
        <main id="main" tabIndex={-1} className="v3-signin-main">
          <div className="v3-signin-box">{body}</div>
          <div className="v3-signin-foot">
            <Image src="/img/favorlogo-black-on-transparent.png" alt="" width={28} height={28} />
            <span className="v3-small v3-muted">Favor Church</span>
          </div>
        </main>
      </div>
    </>
  );
}
