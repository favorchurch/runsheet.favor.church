import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

const skeleton = () => import('./fixtures');

/** The app while signing in (issue 624) for /dev/v3/[render]. */
export const arrivalSkeletonFixtures: Record<string, ComponentType> = {
  'ar-a-home': dynamic(() => skeleton().then((m) => m.ArrivalHome)),
  'ar-a-home-collapsed': dynamic(() => skeleton().then((m) => m.ArrivalHomeCollapsed)),
  'ar-a-services': dynamic(() => skeleton().then((m) => m.ArrivalServices)),
  'ar-a-runsheet': dynamic(() => skeleton().then((m) => m.ArrivalRunsheet)),
  'ar-a-roster': dynamic(() => skeleton().then((m) => m.ArrivalRoster)),
  'ar-a-signing-in': dynamic(() => skeleton().then((m) => m.ArrivalSigningIn)),
  'ar-a-late-refused': dynamic(() => skeleton().then((m) => m.ArrivalLateRefused)),
  'ar-a-signed-in': dynamic(() => skeleton().then((m) => m.ArrivalSignedIn)),
};
