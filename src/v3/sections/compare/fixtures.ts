import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/**
 * Runsheet 255: section headings in Compare, with two and with four services, and where only headings differ.
 * Also the Duplicate and Delete service sheets of a runsheet with headings.
 */
export const sectionCompareFixtures: Record<string, ComponentType> = {
  'S255-compare': dynamic(() => screens().then((m) => m.SectionsCompareTwo)),
  'S255-compare-four': dynamic(() => screens().then((m) => m.SectionsCompareFour)),
  'S255-compare-differs': dynamic(() => screens().then((m) => m.SectionsCompareDiffers)),
  'S255-sheet-duplicate': dynamic(() => screens().then((m) => m.SectionsDuplicateSheet)),
  'S255-sheet-delete': dynamic(() => screens().then((m) => m.SectionsDeleteSheet)),
};
