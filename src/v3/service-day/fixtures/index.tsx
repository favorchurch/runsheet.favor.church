import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse.
const load = () => import('./screens');

/** The day's services as tabs (issue 670), for /dev/v3/S670-*. */
export const serviceTabsFixtures: Record<string, ComponentType> = {
  'S670-tabs': dynamic(() => load().then((m) => m.ServiceTabsScreen)),
  'S670-viewer': dynamic(() => load().then((m) => ({ default: () => <m.ServiceTabsScreen role="volunteer" /> }))),
  'S670-alone': dynamic(() => load().then((m) => ({ default: () => <m.ServiceTabsScreen alone /> }))),
};
