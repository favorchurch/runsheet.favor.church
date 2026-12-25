import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

/**
 * Runsheet 255: Classic (table, songs over, compare) and the PDF with section headings, and the table and
 * the PDF without any. Loaded on demand, so Jest, which reads the registry, never loads the screens.
 */
export const sectionReadFixtures: Record<string, ComponentType> = {
  'S255-classic': dynamic(() => import('./screens/SectionsClassic')),
  'S255-classic-over': dynamic(() => import('./screens/OverClassic')),
  'S255-classic-compare': dynamic(() => import('./screens/SectionsCompare')),
  'S255-classic-plain': dynamic(() => import('./screens/PlainClassic')),
  'S255-pdf': dynamic(() => import('./screens/SectionsPdf')),
  'S255-pdf-plain': dynamic(() => import('./screens/PlainPdf')),
};
