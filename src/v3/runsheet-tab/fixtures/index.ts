import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse, and the registry
// is imported by tests that never render them.
const screens = () => import('./screens');

/** Runsheet tab renders (SPEC section 9) for /dev/v3/[render]. */
export const runsheetTabFixtures: Record<string, ComponentType> = {
  M29: dynamic(() => screens().then((m) => m.M29RunsheetDuring)),
  M30: dynamic(() => screens().then((m) => m.M30RunsheetAudioView)),
  M31: dynamic(() => screens().then((m) => m.M31RunsheetBefore)),
  M32: dynamic(() => screens().then((m) => m.M32NoneToday)),
  M56: dynamic(() => screens().then((m) => m.M56EarlierCollapsed)),
  M57: dynamic(() => screens().then((m) => m.M57EarlierShown)),
  D09: dynamic(() => screens().then((m) => m.M57EarlierShown)),
  D20: dynamic(() => screens().then((m) => m.M56EarlierCollapsed)),
};
