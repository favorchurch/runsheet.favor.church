import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand like the other fixture indexes: these import stylesheets, which Jest cannot parse.
const overlays = () => import('./MotionOverlays');

/** Overlay motion stills (SPEC section 9, MG-37 and MG-38) for /dev/v3/[render]. */
export const uiFixtures: Record<string, ComponentType> = {
  'MG-37': dynamic(() => overlays().then((m) => m.SheetRisingMid)),
  'MG-38': dynamic(() => overlays().then((m) => m.ViewMenuOpening)),
};
