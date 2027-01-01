/**
 * Whether the My roster calendar is hidden on a wide screen. Kept on this device for each person, in a cookie, so
 * the server draws the page as it was left and nothing jumps on load (as the rail does). Shown by default.
 */
const HIDDEN = 'hidden';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export const calendarCookieName = (personId: number) => `runsheet-v3-roster-cal-${personId}`;

export function isCalendarHidden(value: string | null | undefined): boolean {
  return value === HIDDEN;
}

/** document.cookie assignment for the new state. Shown clears the cookie. */
export function calendarCookie(personId: number, hidden: boolean): string {
  return hidden
    ? `${calendarCookieName(personId)}=${HIDDEN}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`
    : `${calendarCookieName(personId)}=; path=/; max-age=0; samesite=lax`;
}

/** This visit's choices. Coming back to Roster can reuse a page the server drew before the choice was made. */
const chosen = new Map<number, boolean>();

export function calendarStartsHidden(personId: number | undefined, fromServer: boolean): boolean {
  return (personId === undefined ? undefined : chosen.get(personId)) ?? fromServer;
}

export function saveCalendarHidden(personId: number | undefined, hidden: boolean): void {
  if (personId === undefined) return;
  chosen.set(personId, hidden);
  document.cookie = calendarCookie(personId, hidden);
}
