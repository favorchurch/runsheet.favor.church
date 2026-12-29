'use client';

import '@/v3/shell/shell.css';
import '@/v3/home/home-day.css';
import '@/v3/workspace/workspace.css';
import './skeleton.css';
import '@/v3/signin/signin.css';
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
