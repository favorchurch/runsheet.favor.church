'use client';

import '@/v3/shell/shell.css';
import '@/v3/home/home-day.css';
import '@/v3/workspace/workspace.css';
import './skeleton.css';
import '@/v3/signin/signin.css';
import { V3Root } from '@/v3/shell/V3Root';
import { Suspense, use, useState } from 'react';
import { SignInScreen } from '@/v3/signin/SignInScreen';
import { ArrivalShell } from './ArrivalShell';

// The Next.js development badge sits over the rail's account place and would hide "Signing in". Fixtures only.
const HIDE_DEV_BADGE = 'nextjs-portal { display: none !important; }';

function Arrival({ path, collapsed }: { path: string; collapsed?: boolean }) {
  return (
    <>
      <style>{HIDE_DEV_BADGE}</style>
      <ArrivalShell path={path} initialCollapsed={collapsed} />
    </>
  );
}

export const ArrivalHome = () => <Arrival path="/" />;
export const ArrivalHomeCollapsed = () => <Arrival path="/" collapsed />;
export const ArrivalServices = () => <Arrival path="/services" />;
export const ArrivalRunsheet = () => <Arrival path="/runsheet" />;
export const ArrivalRoster = () => <Arrival path="/roster" />;
/**
 * /signin while the automatic start runs: a tab pressed here is kept, the time limit brings today's card, and
 * so does a return from the back cache. It does not leave for the sign-in.
 */
export const ArrivalSigningIn = () => (
  <>
    <style>{HIDE_DEV_BADGE}</style>
    <SignInScreen state="signedOut" returnTo="/" initialStarting />
  </>
);
function Refused({ answer }: { answer: Promise<void> }) {
  use(answer);
  return <SignInScreen state="ineligible" email="rina.torres@example.org" />;
}

/** A refusal that arrives after the shell was streamed, swapped in as the app's layout does it. */
export function ArrivalLateRefused() {
  const [answer] = useState(() => new Promise<void>((resolve) => setTimeout(resolve, 3_000)));
  return (
    <>
      <style>{HIDE_DEV_BADGE}</style>
      <Suspense fallback={<ArrivalShell path="/" />}>
        <Refused answer={answer} />
      </Suspense>
    </>
  );
}
/**
 * A page inside the app's own root, as the sign-in comes back to: its boot script opens a tab kept while
 * signing in. The gallery's layout does not run that script.
 */
export const ArrivalSignedIn = () => (
  <V3Root>
    <Arrival path="/" />
  </V3Root>
);
