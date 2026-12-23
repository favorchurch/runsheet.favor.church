import 'server-only';
import { RSVP_LIVE_TEAM_URL, RSVP_PREVIEW_TEAM_URL } from './rsvpLink';

/**
 * The one read of RSVP_LINK_ENABLED (runsheet#455): the "Check in team" link to RSVP and arrival from
 * RSVP. Off unless the value is exactly "true". Client components get it through RsvpLinkProvider.
 */
export function rsvpLinkEnabled(): boolean {
  return process.env.RSVP_LINK_ENABLED === 'true';
}

/**
 * The address the link opens, or null while the flag is off. Live check-in only on the production
 * deployment: previews and local runs open RSVP's preview, so a tester never checks a real team in.
 */
export function rsvpTeamUrl(): string | null {
  if (!rsvpLinkEnabled()) return null;
  return process.env.VERCEL_ENV === 'production' ? RSVP_LIVE_TEAM_URL : RSVP_PREVIEW_TEAM_URL;
}
