import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Issue 453 renders for /dev/v3/[render]: photos of people. Drawn sample faces; no server action is called. */
export const photoFixtures: Record<string, ComponentType> = {
  'FR-photos-grid': dynamic(() => screens().then((m) => m.PhotosGrid)),
  'FR-photos-picker': dynamic(() => screens().then((m) => m.PhotosPicker)),
  'FR-photos-member': dynamic(() => screens().then((m) => m.PhotosMember)),
  'FR-photos-key-roles': dynamic(() => screens().then((m) => m.PhotosKeyRoles)),
};
