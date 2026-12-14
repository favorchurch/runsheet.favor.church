import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse, and the registry
// is imported by tests that never render them.
const load = () => import('./Rev5Fixtures');

/** Revision 5 SPEC section 9 renders that no feature owns: rail states, the Account sheet, the Services error. */
export const rev5Fixtures: Record<string, ComponentType> = {
  D17: dynamic(() => load().then((m) => m.D17WorkspaceRailCollapsed)),
  D21: dynamic(() => load().then((m) => m.D21RailCollapsingMid)),
  D23: dynamic(() => load().then((m) => m.D23RailCollapsedLogoHover)),
  M35: dynamic(() => load().then((m) => m.M35ServicesError)),
  M42: dynamic(() => load().then((m) => m.M42AccountDialog)),
  T06: dynamic(() => load().then((m) => m.T06RosterRailCollapsed)),
};
