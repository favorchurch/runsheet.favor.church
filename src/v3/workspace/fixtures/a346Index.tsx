import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { A346Options } from './a346';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screen = (options: A346Options): ComponentType =>
  dynamic(() => import('./a346').then((m) => ({ default: () => <m.A346Screen {...options} /> })));

/**
 * Issue 346 (Aa text sheet, Gold Stamp R6) for /dev/v3/[render]. Each id is A346- plus the stamped render's id;
 * the capture sets that render's viewport: phone 390x844 (M), narrow 360x740 (S), landscape 844x390 (L),
 * tablet 820x1180 (T), desktop 1440x900, 1024x768, 1920x1000 and 1200x800 (D).
 */
export const a346Fixtures: Record<string, ComponentType> = {
  'A346-M01': screen({}),
  'A346-M04': screen({ open: true }),
  'A346-M06': screen({ open: true, size: 3, font: 'inter' }),
  'A346-M07': screen({ open: true, size: -3 }),
  'A346-M10': screen({ open: true, table: true }),
  'A346-S01': screen({ open: true }),
  'A346-L01': screen({ open: true }),
  'A346-T01': screen({ open: true }),
  'A346-D01': screen({}),
  'A346-D04': screen({ open: true }),
  'A346-D06': screen({ open: true, table: true }),
  'A346-D08': screen({ open: true }),
  'A346-D10': screen({ open: true }),
  'A346-D11': screen({ open: true, table: true }),
  'A346-D12': screen({ open: true }),
};
