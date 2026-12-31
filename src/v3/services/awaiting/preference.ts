/**
 * Whether events without a runsheet are listed, kept per device in a cookie so the server draws the list as it
 * was left and nothing jumps on load (as the rail does, shell/railPreference.ts). Shown until switched off.
 */
export const AWAITING_COOKIE = 'runsheet-v3-awaiting';
const HIDDEN = 'hidden';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export const isAwaitingShown = (value: string | null | undefined): boolean => value !== HIDDEN;

/** The choice in a document.cookie string. */
export function awaitingShownIn(cookies: string): boolean {
  const found = cookies.split('; ').find((part) => part.startsWith(`${AWAITING_COOKIE}=`));
  return isAwaitingShown(found?.slice(AWAITING_COOKIE.length + 1));
}

/** document.cookie assignment for the choice. Shown clears the cookie. */
export function awaitingCookie(shown: boolean): string {
  return shown
    ? `${AWAITING_COOKIE}=; path=/; max-age=0; samesite=lax`
    : `${AWAITING_COOKIE}=${HIDDEN}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
}
