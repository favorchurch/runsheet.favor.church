'use client';

import { SignInScreen } from './SignInScreen';
import './signin.css';

const EMAIL = 'bea.villanueva@example.org';

/** M43 / D15: signed out. */
export function SignInSignedOut() {
  return <SignInScreen state="signedOut" />;
}

/** Opening sign-in: the button is busy after a click. */
export function SignInOpening() {
  return <SignInScreen state="signedOut" initialOpening />;
}

/** Offline: signing in needs a connection, so the action is disabled with the reason. */
export function SignInOffline() {
  return <SignInScreen state="signedOut" forceOffline />;
}

/** M44: access check failed, with Try again. */
export function SignInAccessCheckFailed() {
  return <SignInScreen state="failed" email={EMAIL} />;
}

/** M45: no access (ineligible). */
export function SignInNoAccess() {
  return <SignInScreen state="ineligible" email={EMAIL} />;
}
