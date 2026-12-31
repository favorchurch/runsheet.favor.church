import dynamic from 'next/dynamic';
import { createElement, type ComponentType } from 'react';
import type { R6Options } from '@/v3/live-edit/fixtures/screens';
import { SECTION_ROW } from '../fixtures/rows';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screen = (options: R6Options): ComponentType =>
  dynamic(() => import('@/v3/live-edit/fixtures/screens').then((m) => ({ default: () => createElement(m.R6Screen, options) })));

/** The 9AM service a little before it starts, with editing on. */
const BEFORE_IT_STARTS: R6Options = { service: 'sun9', clock: 'before', sections: 'sections' };

/**
 * Runsheet 255: section headings in the Timeline and the Template, over R1's made-up rows. The same ids
 * serve the code before the headings, which reads them as 0-minute activities.
 */
export const sectionTimelineFixtures: Record<string, ComponentType> = {
  'S255-timeline': screen(BEFORE_IT_STARTS),
  'S255-before': screen({ ...BEFORE_IT_STARTS, sections: 'before' }),
  'S255-open': screen({ ...BEFORE_IT_STARTS, expanded: [SECTION_ROW.fastSongs], reveal: SECTION_ROW.fastSongs }),
  'S255-over': screen({ ...BEFORE_IT_STARTS, sections: 'over', reveal: SECTION_ROW.fastSongs }),
  'S255-free': screen({ ...BEFORE_IT_STARTS, sections: 'free', reveal: SECTION_ROW.fastSongs }),
  'S255-viewer': screen({ ...BEFORE_IT_STARTS, role: 'volunteer' }),
  'S255-lighting': screen({ ...BEFORE_IT_STARTS, view: 'lighting' }),
  'S255-reorder': screen({ ...BEFORE_IT_STARTS, reorder: { selected: SECTION_ROW.fastSongs } }),
  'S255-swiped': screen({ ...BEFORE_IT_STARTS, swiped: { id: SECTION_ROW.fastSongs, side: 'end' }, reveal: SECTION_ROW.fastSongs }),
  'S255-live': screen({ ...BEFORE_IT_STARTS, clock: 'during' }),
  'S255-live-hidden': screen({ ...BEFORE_IT_STARTS, clock: 'during', hideEarlier: true }),
  'S255-template': screen({ service: 't1', sections: 'sections' }),
  'S255-templates': dynamic(() => import('@/v3/services/fixtures/ServicesFixtures').then((m) => m.SectionTemplates)),
};
