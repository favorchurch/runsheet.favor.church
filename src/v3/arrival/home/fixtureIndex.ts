import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

const home = () => import('./fixtures');

/** The saved Home and the fresh one in its place (issue 624) for /dev/v3/[render]. */
export const arrivalHomeFixtures: Record<string, ComponentType> = {
  'ar-b-home': dynamic(() => home().then((m) => m.SavedHomeView)),
  'ar-b-home-fresh': dynamic(() => home().then((m) => m.FreshHomeView)),
  'ar-b-home-failed': dynamic(() => home().then((m) => m.SavedHomeFailedView)),
  'ar-b-home-offline': dynamic(() => home().then((m) => m.SavedHomeOfflineView)),
  'ar-b-home-earlier': dynamic(() => home().then((m) => m.SavedHomeEarlierView)),
  'ar-b-home-access-lost': dynamic(() => home().then((m) => m.SavedHomeAccessLostView)),
};
