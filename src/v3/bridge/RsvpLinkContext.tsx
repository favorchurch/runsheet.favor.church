'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { RsvpLink } from '@/lib/v3/bridge/rsvpLink';

// Fixtures may not import from @/lib (the gallery's isolation test), and they only ever link to preview.
export { RSVP_PREVIEW_TEAM_URL } from '@/lib/v3/bridge/rsvpLink';

const RsvpLinkContext = createContext<{ teamUrl: string | null; now?: Date }>({ teamUrl: null });

/**
 * Carries the server's answer to the screens: RSVP's team address, or null with RSVP_LINK_ENABLED off.
 * Without it every screen is as with the flag off. `now` is for fixtures and tests: the moment "today"
 * is judged against.
 */
export function RsvpLinkProvider({ teamUrl, now, children }: { teamUrl: string | null; now?: Date; children: ReactNode }) {
  return <RsvpLinkContext.Provider value={{ teamUrl, now }}>{children}</RsvpLinkContext.Provider>;
}

/** What to build links from, or null while the flag is off. */
export function useRsvpLink(): RsvpLink | null {
  const { teamUrl, now } = useContext(RsvpLinkContext);
  return teamUrl ? { teamUrl, now: now ?? new Date() } : null;
}
