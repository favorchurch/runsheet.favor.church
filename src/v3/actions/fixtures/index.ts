import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { copyFromFixtures } from './copyFrom';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse, and the registry
// is imported by tests that never render them.
const screens = () => import('./screens');

/** Service action renders (SPEC section 9) for /dev/v3/[render]. */
export const actionFixtures: Record<string, ComponentType> = {
  M37: dynamic(() => screens().then((m) => m.M37Song)),
  M38: dynamic(() => screens().then((m) => m.M38Share)),
  M41: dynamic(() => screens().then((m) => m.M41CopyChanges)),
  'D11-ws': dynamic(() => screens().then((m) => m.D11WorkspaceCompare)),
  'actions-export': dynamic(() => screens().then((m) => m.ExportSheetScreen)),
  'actions-duplicate': dynamic(() => screens().then((m) => m.DuplicateSheetScreen)),
  'actions-delete': dynamic(() => screens().then((m) => m.DeleteSheetScreen)),
  'actions-copy-song': dynamic(() => screens().then((m) => m.CopySongPreview)),
  ...copyFromFixtures,
};
