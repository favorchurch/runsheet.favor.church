import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse, and the registry
// is imported by tests that never render them.
const load = () => import('./N267Fixtures');

/** Contextual Runsheet tab states (issue 267, R2) for /dev/v3/[render]. Static mocked scope only. */
export const n267Fixtures: Record<string, ComponentType> = {
  'N267-services': dynamic(() => load().then((m) => m.N267Services)),
  'N267-upcoming': dynamic(() => load().then((m) => m.N267Upcoming)),
  'N267-live': dynamic(() => load().then((m) => m.N267Live)),
  'N267-ended': dynamic(() => load().then((m) => m.N267Ended)),
  'N267-live-collapsed': dynamic(() => load().then((m) => m.N267LiveCollapsed)),
  'N356-roster-live': dynamic(() => load().then((m) => m.N356RosterLive)),
  'N356-services-live': dynamic(() => load().then((m) => m.N356ServicesLive)),
  'N267-upcoming-collapsed': dynamic(() => load().then((m) => m.N267UpcomingCollapsed)),
};
