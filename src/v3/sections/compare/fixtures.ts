import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Runsheet 255: section headings in Compare, with two and with four services. */
export const sectionCompareFixtures: Record<string, ComponentType> = {
  'S255-compare': dynamic(() => screens().then((m) => m.SectionsCompareTwo)),
  'S255-compare-four': dynamic(() => screens().then((m) => m.SectionsCompareFour)),
};
