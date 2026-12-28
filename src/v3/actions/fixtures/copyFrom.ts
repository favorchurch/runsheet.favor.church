import dynamic from 'next/dynamic';
import { createElement, type ComponentType } from 'react';
import { withLook } from '@/v3/fixtures/look/withLook';
import type { CopyScene } from './copyFromScreens';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const scene = (name: CopyScene): ComponentType => dynamic(() => import('./copyFromScreens').then((m) => ({ default: () => createElement(m.CopyFromScreen, { scene: name }) })));

/** Issue 543 A (Copy rows from another service) renders for /dev/v3/F543-a*, named as the stamped pictures are. */
export const copyFromFixtures: Record<string, ComponentType> = {
  'F543-a': scene('a'),
  'F543-a-menu': scene('menu'),
  'F543-a-menu-unsaved': scene('menu-unsaved'),
  'F543-a-menu-offline': scene('menu-offline'),
  'F543-a-menu-viewer': scene('menu-viewer'),
  'F543-a-service': scene('service'),
  'F543-a-service-loading': scene('service-loading'),
  'F543-a-service-error': scene('service-error'),
  'F543-a-service-none': scene('service-none'),
  'F543-a-rows': scene('rows'),
  'F543-a-rows-loading': scene('rows-loading'),
  'F543-a-rows-error': scene('rows-error'),
  'F543-a-review': scene('review'),
  'F543-a-review-classic': withLook('classic', scene('review')),
  'F543-a-review-live': scene('review-live'),
  'F543-a-busy': scene('busy'),
  'F543-a-part': scene('part'),
};
