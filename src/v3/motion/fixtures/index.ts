import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand like the other fixture indexes: the registry is imported by tests that never render them.
const tokens = () => import('./MotionTokens');

/** Motion renders for /dev/v3/[render]. */
export const motionFixtures: Record<string, ComponentType> = {
  'motion-tokens': dynamic(() => tokens().then((m) => m.MotionTokensGallery)),
};
