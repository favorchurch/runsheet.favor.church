import dynamic from 'next/dynamic';
import { createElement, type ComponentType } from 'react';
import type { ResetScene } from './screens';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const scene = (id: string, more: Omit<ResetScene, 'id'> = {}): Record<string, ComponentType> => ({
  [id]: dynamic(() => import('./screens').then((m) => ({ default: () => createElement(m.R309Reset, { scene: { id, ...more } }) }))),
});

/** Issue 309 "Reset to template" renders for /dev/v3/[render]. */
export const resetFixtures: Record<string, ComponentType> = {
  ...scene('R309-reset', { open: true }),
  ...scene('R309-reset-play'),
  ...scene('R309-reset-stop', { next: 'stop' }),
  ...scene('R309-reset-none', { next: 'refuse' }),
  ...scene('R309-reset-editing', { editing: true }),
  ...scene('R309-reset-live', { live: true }),
  ...scene('R309-reset-offline', { offline: true }),
  ...scene('R309-reset-viewer', { viewer: true }),
  ...scene('R309-reset-template', { isTemplate: true }),
  ...scene('R309-reset-no-template', { template: 'none' }),
  ...scene('R309-reset-sections', { template: 'sections' }),
};
