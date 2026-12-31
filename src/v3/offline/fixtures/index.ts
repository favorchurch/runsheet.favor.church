import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Offline renders (SPEC section 9) for /dev/v3/[render]. */
export const offlineFixtures: Record<string, ComponentType> = {
  M24: dynamic(() => screens().then((m) => m.M24OfflineReading)),
  'M24-connection': dynamic(() => screens().then((m) => m.M24ConnectionReading)),
};

export const u318Fixtures: Record<string, ComponentType> = {
  'U318-unsaved-strip': dynamic(() => screens().then((m) => m.U318UnsavedKept)),
};
