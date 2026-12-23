'use client';

import type { ComponentType } from 'react';
import { RSVP_PREVIEW_TEAM_URL } from '@/lib/v3/bridge/rsvpLink';
import { RsvpLinkProvider } from '@/v3/bridge/RsvpLinkContext';
import { LeaderMine, LeaderTeamGrid, LeaderTeamOneService } from '@/v3/roster/leader/fixtures';
import { RsvpTable } from '@/v3/workspace/fixtures/keyRolesStrip/screens';
import { RsvpTimeline } from '@/v3/workspace/fixtures/screens';

/** The fixture with the flag on, judged on the morning of the fixtures' own `date`. */
function linked(date: string, Fixture: ComponentType): ComponentType {
  const now = new Date(`${date}T02:00:00Z`);
  return function LinkedFixture() {
    return (
      <RsvpLinkProvider teamUrl={RSVP_PREVIEW_TEAM_URL} now={now}>
        <Fixture />
      </RsvpLinkProvider>
    );
  };
}

export const ServicePage = linked('2026-12-13', RsvpTimeline);
export const TablePage = linked('2026-12-13', RsvpTable);
export const TeamGrid = linked('2026-12-14', LeaderTeamGrid);
export const TeamGridOneService = linked('2026-12-14', LeaderTeamOneService);
export const MyRoster = linked('2026-12-13', LeaderMine);
