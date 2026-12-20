import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the fixtures import stylesheets Jest cannot parse.
const viewer = () => import('./fixtures');
const leader = () => import('@/v3/roster/leader/fixtures');

/** Read-only Team grid renders (#335) for /dev/v3/[render]. Fixture data only; no server action is called. */
export const rosterViewerFixtures: Record<string, ComponentType> = {
  'V335-vol1': dynamic(() => viewer().then((m) => m.ViewerVolunteer)),
  'V335-vol2': dynamic(() => viewer().then((m) => m.ViewerTwoTeams)),
  'V335-staff': dynamic(() => viewer().then((m) => m.ViewerStaff)),
  'V335-leader': dynamic(() => leader().then((m) => m.LeaderTeamGrid)),
  'V335-next': dynamic(() => viewer().then((m) => m.ViewerNext)),
  'V335-prev': dynamic(() => viewer().then((m) => m.ViewerPrev)),
  'V335-loading': dynamic(() => viewer().then((m) => m.ViewerLoading)),
  'V335-empty': dynamic(() => viewer().then((m) => m.ViewerEmpty)),
  'V335-error': dynamic(() => viewer().then((m) => m.ViewerError)),
  'V335-offline': dynamic(() => viewer().then((m) => m.ViewerOffline)),
  'V335-mine': dynamic(() => viewer().then((m) => m.ViewerMine)),
};
