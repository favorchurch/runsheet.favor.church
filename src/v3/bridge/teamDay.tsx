import type { RunsheetCampusCode } from '@/lib/runsheetCampus';
import type { GridOccurrence } from '@/lib/v3/roster/leader/leaderTypes';
import { teamDayRsvpLink } from '@/lib/v3/bridge/rsvpLink';
import { RsvpCheckInLink } from './RsvpCheckInLink';
import { useRsvpLink } from './RsvpLinkContext';

/** The Team grid's one link and the day it belongs to. None while off or offline, or for a team with no campus. */
export function useTeamDayRsvp(occurrences: readonly GridOccurrence[], campus: RunsheetCampusCode | null, online: boolean) {
  const link = useRsvpLink();
  return link && online && campus ? teamDayRsvpLink(occurrences, campus, link) : null;
}

/** A day band's label, with the link beside it on the linked day. */
export function TeamDayLabel({ label, href }: { label: string; href?: string }) {
  return (
    <span>
      {label}
      {href ? <RsvpCheckInLink href={href} className="v3-door-band" /> : null}
    </span>
  );
}
