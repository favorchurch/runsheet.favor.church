'use client';

import { SignInScreen } from './SignInScreen';
import './signin.css';

const EMAIL = 'bea.villanueva@example.org';
const LONG_EMAIL = 'bernadette.villanueva-santiago.worship@favorchurch-volunteers.example.org';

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

/** Auth0 refused the sign-in. */
export function SignInDenied() {
  return <SignInScreen state="signedOut" problem="denied" />;
}

/** The last sign-in did not finish. */
export function SignInUnfinished() {
  return <SignInScreen state="signedOut" problem="failed" />;
}

/** M44: access check failed, with Try again. */
export function SignInAccessCheckFailed() {
  return <SignInScreen state="failed" email={EMAIL} />;
}

/** Access check retrying: Try again is busy and reads "Checking again". */
export function SignInChecking() {
  return <SignInScreen state="failed" email={EMAIL} initialChecking />;
}

/** M45: no access (ineligible). */
export function SignInNoAccess() {
  return <SignInScreen state="ineligible" email={EMAIL} />;
}

/** Access check failed with an email too long for one line. */
export function SignInAccessCheckFailedLongEmail() {
  return <SignInScreen state="failed" email={LONG_EMAIL} />;
}

/** No access with an email too long for one line. */
export function SignInNoAccessLongEmail() {
  return <SignInScreen state="ineligible" email={LONG_EMAIL} />;
}
