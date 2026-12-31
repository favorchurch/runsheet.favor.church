import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

/**
 * Runsheet 255: the PDF with section headings and without any. Loaded on demand, so Jest, which reads
 * the registry, never loads the screens.
 */
export const sectionReadFixtures: Record<string, ComponentType> = {
  'S255-pdf': dynamic(() => import('./screens/SectionsPdf')),
  'S255-pdf-plain': dynamic(() => import('./screens/PlainPdf')),
};
