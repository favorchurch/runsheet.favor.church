/**
 * A refused request from someone whose sign-in has ended. getRockSession throws
 * FORBIDDEN when Auth0 has no session. Left uncaught in a server action, that
 * came back as a 500, and the person only saw that their save did not stick
 * (prod, 2026-12-20, service 247). Server actions catch it and answer with a
 * plain refusal instead. They cannot set an HTTP status, so writes carry
 * `status: 403` in their result.
 */
export const SIGNED_OUT_STATUS = 403;

/** Shown for a refused write. Plain words: what happened, what to do, and that nothing on screen was lost. */
export const SIGNED_OUT_SAVE_MESSAGE =
  "You're signed out, so this wasn't saved. Sign in again, then save. Your changes are still on this screen.";

/** What the V3 view check answers when there is no session, and only then: the browser can tell by it that the sign-in ended. */
export const AUTH_REQUIRED_ERROR = 'Unauthorized: Authentication required.';

/** Shown for a refused read. */
export const SIGNED_OUT_MESSAGE = "You're signed out. Sign in again to keep going.";

/** Thrown by getRockSession when there is no Auth0 session. Keeps the FORBIDDEN message existing checks match. */
export class SignedOutError extends Error {
  readonly status = SIGNED_OUT_STATUS;

  constructor() {
    super('FORBIDDEN');
    this.name = 'SignedOutError';
  }
}

export function isSignedOutError(error: unknown): boolean {
  return error instanceof Error && error.message === 'FORBIDDEN';
}

/** Reads the session, or null when signed out. Any other failure is rethrown. */
export async function sessionOrSignedOut<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (isSignedOutError(error)) return null;
    throw error;
  }
}
