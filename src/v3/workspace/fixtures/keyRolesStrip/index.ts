import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Issue 301 Key roles strip renders, R301-<stamped scene> for /dev/v3/[render]. */
export const keyRolesStripFixtures: Record<string, ComponentType> = {
  'R301-table-key-roles-closed-default': dynamic(() => screens().then((m) => m.TableStripClosed)),
  'R301-table-key-roles-open': dynamic(() => screens().then((m) => m.TableStripOpen)),
  'R301-view-only-person-table': dynamic(() => screens().then((m) => m.ViewOnlyTable)),
  'R301-campus-not-linked-to-rock-brisbane': dynamic(() => screens().then((m) => m.BrisbaneTable)),
  'R301-live-service-table': dynamic(() => screens().then((m) => m.LiveTable)),
};
