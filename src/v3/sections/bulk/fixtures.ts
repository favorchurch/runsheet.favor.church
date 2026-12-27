import dynamic from 'next/dynamic';
import { createElement, type ComponentType } from 'react';
import type { TableScene } from './screens';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screen = (scene: TableScene): ComponentType =>
  dynamic(() => import('./screens').then((m) => ({ default: () => createElement(m.SectionTableScreen, { scene }) })));

/** The Table with section headings (runsheet 255), for /dev/v3/S255-bulk*. */
export const sectionTableFixtures: Record<string, ComponentType> = {
  'S255-bulk': screen('sections'),
  'S255-bulk-over': screen('over'),
  'S255-bulk-viewer': screen('viewer'),
  'S255-bulk-menu': screen('menu'),
  'S255-bulk-undo': screen('undo'),
};
