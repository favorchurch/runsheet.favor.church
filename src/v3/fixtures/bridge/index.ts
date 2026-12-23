import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** runsheet#455 renders of the link to RSVP's team check-in, for /dev/v3/[render]. */
export const bridgeFixtures: Record<string, ComponentType> = {
  'RSVP-service': dynamic(() => screens().then((m) => m.ServicePage)),
  'RSVP-table': dynamic(() => screens().then((m) => m.TablePage)),
  'RSVP-team': dynamic(() => screens().then((m) => m.TeamGrid)),
  'RSVP-team-one': dynamic(() => screens().then((m) => m.TeamGridOneService)),
  'RSVP-mine': dynamic(() => screens().then((m) => m.MyRoster)),
};
