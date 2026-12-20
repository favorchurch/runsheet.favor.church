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
  'viewer-timeline': dynamic(() => screens().then((m) => m.V305ViewerTimeline)),
  'viewer-table': dynamic(() => screens().then((m) => m.V305ViewerTable)),
  D08: dynamic(() => screens().then((m) => m.D08BulkSaveFailed)),
};

/** Motion renders (SPEC 14.6, 14.15, renders/MG-*) for the editor as the same object. */
export const editorMotionFixtures: Record<string, ComponentType> = {
  'MG-32': dynamic(() => screens().then((m) => m.MG32EditorGrowMid)),
  'MG-33': dynamic(() => screens().then((m) => m.MG33EditorOpen)),
  'MG-34': dynamic(() => screens().then((m) => m.MG34EditorReturnMid)),
  'MG-D6': dynamic(() => screens().then((m) => m.MG33EditorOpen)),
  'MG-T3': dynamic(() => screens().then((m) => m.MG33EditorOpen)),
  'MG-T3-mid': dynamic(() => screens().then((m) => m.MGT3PanelSlideMid)),
};
