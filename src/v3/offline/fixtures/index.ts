import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Offline and reconciliation renders (SPEC section 9) for /dev/v3/[render]. */
export const offlineFixtures: Record<string, ComponentType> = {
  M24: dynamic(() => screens().then((m) => m.M24OfflinePending)),
  M25: dynamic(() => screens().then((m) => m.M25ReconnectStrip)),
  M26: dynamic(() => screens().then((m) => m.M26Reconcile)),
  M27: dynamic(() => screens().then((m) => m.M27ReconcileFailed)),
  M28: dynamic(() => screens().then((m) => m.M28AccessChanged)),
};

export const u318Fixtures: Record<string, ComponentType> = {
  'U318-unsaved-strip': dynamic(() => screens().then((m) => m.U318UnsavedStrip)),
};
