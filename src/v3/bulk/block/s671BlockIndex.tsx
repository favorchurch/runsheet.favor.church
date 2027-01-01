import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { S671State } from './s671Screens';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse.
const load = () => import('./s671Screens');
const scene = (state: S671State): ComponentType => dynamic(() => load().then((m) => ({ default: () => <m.S671Screen state={state} /> })));

/** A block of cells (issue 671), for /dev/v3/S671-*. */
export const blockFixtures: Record<string, ComponentType> = {
  'S671-table': scene('table'),
  'S671-block': scene('block'),
  'S671-copied': scene('copied'),
  'S671-scrolled': scene('scrolled'),
  'S671-viewer': scene('viewer'),
  'S671-menu': scene('menu'),
  'S671-cleared': scene('cleared'),
  'S671-bold': scene('bold'),
  'S671-pasted': scene('pasted'),
  'S671-missing': scene('missing'),
  'S671-sections': scene('sections'),
  'S671-reordered': scene('reordered'),
};
