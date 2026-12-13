import type { ComponentType } from 'react';
import { D16KeyboardFocusRing } from './gallery/D16';
import { PrimitivesGallery } from './gallery/Primitives';
import { D22SidebarCollapsed, M01HomeVolunteer } from '@/v3/shell/fixtures/M01';
import {
  SignInAccessCheckFailed,
  SignInNoAccess,
  SignInOffline,
  SignInOpening,
  SignInSignedOut,
} from '@/v3/signin/fixtures';

/**
 * Render id (SPEC section 9, e.g. "D16") -> fixture screen for /dev/v3/[render].
 * Fixture screens take no props from the route: they render from fixture data only and never
 * call server actions or Rock. Shared registry: add your own entries, one per line, and leave
 * other entries untouched.
 */
export const fixtureRegistry: Record<string, ComponentType> = {
  primitives: PrimitivesGallery,
  D16: D16KeyboardFocusRing,
  M01: M01HomeVolunteer,
  D22: D22SidebarCollapsed,
  M43: SignInSignedOut,
  D15: SignInSignedOut,
  M44: SignInAccessCheckFailed,
  M45: SignInNoAccess,
  'signin-opening': SignInOpening,
  'signin-offline': SignInOffline,
};
