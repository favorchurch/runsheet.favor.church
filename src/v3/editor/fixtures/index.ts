import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Editor and bulk edit renders (SPEC section 9) for /dev/v3/[render]. */
export const editorFixtures: Record<string, ComponentType> = {
  D06: dynamic(() => screens().then((m) => m.D06EditorRipple)),
  M21: dynamic(() => screens().then((m) => m.M21Editor)),
  T02: dynamic(() => screens().then((m) => m.M21Editor)),
  T04: dynamic(() => screens().then((m) => m.D06EditorRipple)),
  M22: dynamic(() => screens().then((m) => m.M22EditorOffline)),
  D12: dynamic(() => screens().then((m) => m.D12FieldConflict)),
  D07: dynamic(() => screens().then((m) => m.D07BulkEdit)),
  D08: dynamic(() => screens().then((m) => m.D08BulkSaveFailed)),
};
