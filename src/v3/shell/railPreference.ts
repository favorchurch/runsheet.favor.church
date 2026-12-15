/**
 * Collapsed rail state, kept per device in a cookie so the server renders the rail at its saved
 * width and nothing jumps on load (SPEC section 5: "collapsed state persists per device").
 */
export const RAIL_COOKIE = 'runsheet-v3-rail';
const COLLAPSED = 'collapsed';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function isRailCollapsed(value: string | null | undefined): boolean {
  return value === COLLAPSED;
}

/** document.cookie assignment for the new state. Expanded clears the cookie. */
export function railCookie(collapsed: boolean): string {
  return collapsed
    ? `${RAIL_COOKIE}=${COLLAPSED}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`
    : `${RAIL_COOKIE}=; path=/; max-age=0; samesite=lax`;
}
