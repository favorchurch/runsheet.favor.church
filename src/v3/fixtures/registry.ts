import type { ComponentType } from 'react';
import { D16KeyboardFocusRing } from './gallery/D16';
import { PrimitivesGallery } from './gallery/Primitives';
import { shellFixtures } from '@/v3/shell/fixtures';
import { workspaceFixtures } from '@/v3/workspace/fixtures';
import { editorFixtures } from '@/v3/editor/fixtures';
import { offlineFixtures } from '@/v3/offline/fixtures';

/**
 * Render id (SPEC section 9, e.g. "D16") -> fixture screen for /dev/v3/[render].
 * Fixture screens take no props from the route: they render from fixture data only and never
 * call server actions or Rock. Shared registry: add your own entries, one per line, and leave
 * other entries untouched.
 */
export const fixtureRegistry: Record<string, ComponentType> = {
  primitives: PrimitivesGallery,
  D16: D16KeyboardFocusRing,
  ...shellFixtures,
  ...workspaceFixtures,
  ...editorFixtures,
  ...offlineFixtures,
};
