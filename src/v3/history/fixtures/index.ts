import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Version history renders (SPEC section 9) for /dev/v3/[render]: D10 at desktop, M40 on a phone. */
export const historyFixtures: Record<string, ComponentType> = {
  D10: dynamic(() => screens().then((m) => m.D10VersionHistory)),
  'D10-raw': dynamic(() => screens().then((m) => m.D10RawHistory)),
  M40: dynamic(() => screens().then((m) => m.D10VersionHistory)),
};
