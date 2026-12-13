import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Change awareness renders (SPEC section 9) for /dev/v3/[render]. */
export const awarenessFixtures: Record<string, ComponentType> = {
  D14: dynamic(() => screens().then((m) => m.D14RemoteChangeArrives)),
};
