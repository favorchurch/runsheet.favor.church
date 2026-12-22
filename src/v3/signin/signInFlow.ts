/**
 * What the sign-in flow shares between the auth route, the /signin page and the screen: the two cookies
 * that stop an automatic start, and the rules that read them.
 */

/** Set by every GET /api/auth/login; holds the return path. Not cleared on success: it stops a loop when the session cookie is lost. */
export const ATTEMPT_COOKIE = 'runsheet_signin_attempt';
export const ATTEMPT_COOKIE_SECONDS = 5 * 60;
/** Set by signing out, cleared by the next successful sign-in. */
export const SIGNED_OUT_COOKIE = 'runsheet_signed_out';
export const SIGNED_OUT_COOKIE_SECONDS = 30 * 24 * 60 * 60;
/** Login route flag: ask Auth0 for a fresh sign-in, so another email can be used. */
export const FRESH_SIGNIN_PARAM = 'fresh';

export type SignInProblem = 'denied' | 'failed';

export interface SignInArrival {
  state: 'signedOut' | 'failed' | 'ineligible';
  /** The `problem` query value, as it arrived. */
  problem: string | undefined;
  signedOut: boolean;
  attempted: boolean;
}

/** Whether /signin starts the sign-in by itself. */
export function shouldAutoStart({ state, problem, signedOut, attempted }: SignInArrival): boolean {
  return state === 'signedOut' && problem === undefined && !signedOut && !attempted;
}

/** Why the last sign-in did not get in, if it did not. Any unknown `problem` value counts as failed. */
export function signInProblem({ problem, attempted }: SignInArrival): SignInProblem | undefined {
  if (problem !== undefined) return problem === 'denied' ? 'denied' : 'failed';
  return attempted ? 'failed' : undefined;
}
