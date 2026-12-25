import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

/**
 * Runsheet 255: Classic (table, songs over, compare) and the PDF with section headings, and the table and
 * the PDF without any. Also compare at full length, the service diff, the live row and a heading being edited, and compare over titles that read alike. Loaded on demand, so Jest, which reads the registry, never loads the screens.
 */
export const sectionReadFixtures: Record<string, ComponentType> = {
  'S255-classic': dynamic(() => import('./screens/SectionsClassic')),
  'S255-classic-over': dynamic(() => import('./screens/OverClassic')),
  'S255-classic-compare': dynamic(() => import('./screens/SectionsCompare')),
  'S255-classic-plain': dynamic(() => import('./screens/PlainClassic')),
  'S255-pdf': dynamic(() => import('./screens/SectionsPdf')),
  'S255-pdf-plain': dynamic(() => import('./screens/PlainPdf')),
  'S255-classic-compare-full': dynamic(() => import('./screens/SectionsCompareFull')),
  'S255-classic-diff': dynamic(() => import('./screens/SectionsDiff')),
  'S255-classic-live': dynamic(() => import('./screens/LiveClassic')),
  'S255-classic-heading-edit': dynamic(() => import('./screens/HeadingEdit')),
  'S255-classic-compare-keys': dynamic(() => import('./screens/SectionsCompareKeys')),
};
