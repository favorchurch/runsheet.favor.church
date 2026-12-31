import dynamic from 'next/dynamic';
import { createElement, type ComponentType } from 'react';
import type { R6Options } from '@/v3/live-edit/fixtures/screens';
import { ACT } from '@/v3/workspace/fixtures/data';
import { SECTION_ROW } from '../fixtures/rows';
import type { SheetMode, SheetStart } from './model';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screen = (options: R6Options): ComponentType =>
  dynamic(() => import('./AfterRouter').then((m) => ({ default: () => createElement(m.AfterRouter, { options }) })));

const BEFORE_IT_STARTS: R6Options = { service: 'sun9', clock: 'before', sections: 'sections' };
/** A runsheet of today (timed song rows, no headings) on which sections can be made. */
const OF_TODAY: R6Options = { ...BEFORE_IT_STARTS, sections: 'before', sectionsOn: true };

const convert = (id: number, start?: SheetStart): R6Options => ({ ...OF_TODAY, sheet: { id, mode: 'convert' as SheetMode, start } });
const timing = (id: number, start?: SheetStart): R6Options => ({ ...BEFORE_IT_STARTS, sheet: { id, mode: 'timing' as SheetMode, start } });
const menuOn = (options: R6Options, id: number): R6Options => ({ ...options, expanded: [id], reveal: id, rowMenu: id });
const slowSongs = { [SECTION_ROW.steadfast]: '10', [SECTION_ROW.evenHere]: '13' };

/**
 * Runsheet 255: R1's "Add and convert" scenes (docs/v3/255-sections/studio/app/scenes.json), over its made-up
 * rows. Its "before" scene is S255-before, with the Timeline's fixtures.
 */
export const SHEET_SCENES: Record<string, R6Options> = {
  'S255-row-menu': menuOn(OF_TODAY, SECTION_ROW.fastSongs),
  'S255-heading-menu': menuOn(BEFORE_IT_STARTS, SECTION_ROW.fastSongs),
  'S255-convert': convert(SECTION_ROW.fastSongs),
  'S255-convert-example': convert(SECTION_ROW.fastSongs, { minutes: { [SECTION_ROW.angelsMedley]: '5', [SECTION_ROW.theJoy]: '10' } }),
  'S255-convert-over': convert(SECTION_ROW.slowSongs, { minutes: slowSongs }),
  'S255-convert-none': convert(SECTION_ROW.slowSongs, { kind: 'none', minutes: slowSongs }),
  'S255-convert-plain': convert(ACT.mc1),
  'S255-convert-long': convert(SECTION_ROW.fastSongs, { split: false }),
  'S255-timing': timing(SECTION_ROW.fastSongs),
  'S255-timing-length': timing(SECTION_ROW.slowSongs),
  'S255-timing-none': timing(SECTION_ROW.message),
  'S255-timing-bad': timing(SECTION_ROW.fastSongs, { at: '08:55' }),
  'S255-editor': { ...BEFORE_IT_STARTS, editorOpen: SECTION_ROW.fastSongs, reveal: SECTION_ROW.fastSongs },
  'S255-delete': { ...BEFORE_IT_STARTS, confirmDelete: SECTION_ROW.fastSongs },
};

export const sectionSheetFixtures: Record<string, ComponentType> = Object.fromEntries(Object.entries(SHEET_SCENES).map(([id, options]) => [id, screen(options)]));
