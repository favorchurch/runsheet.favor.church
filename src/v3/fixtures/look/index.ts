import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse, and the registry
// is imported by tests that never render them.
const load = () => import('./LookFixtures');

/**
 * Issue 302 (Green / Classic look, Gold Stamp R2) for /dev/v3/[render]. Each id is R302- plus the stamped
 * capture's name; the capture sets the viewport: phone 390x844, tablet 820x1180, desktop 1440x900.
 * Each render puts its own look on <html> and takes it off again, and saves nothing on the device.
 */
export const lookFixtures: Record<string, ComponentType> = {
  'R302-green-aa-sheet': dynamic(() => load().then((m) => m.GreenAaSheet)),
  'R302-classic-aa-sheet-with-the-look-row-timeline': dynamic(() => load().then((m) => m.ClassicAaSheetWithTheLookRowTimeline)),
  'R302-classic-home': dynamic(() => load().then((m) => m.ClassicHome)),
  'R302-classic-services-list': dynamic(() => load().then((m) => m.ClassicServicesList)),
  'R302-classic-timeline': dynamic(() => load().then((m) => m.ClassicTimeline)),
};
