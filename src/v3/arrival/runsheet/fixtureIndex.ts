import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

const runsheet = () => import('./fixtures');

/** The saved runsheet (issue 624) before the service, while it runs, and after a failed read then, for /dev/v3/[render]. */
export const arrivalRunsheetFixtures: Record<string, ComponentType> = {
  'ar-b-runsheet': dynamic(() => runsheet().then((m) => m.SavedRunsheetView)),
  'ar-b-runsheet-live': dynamic(() => runsheet().then((m) => m.SavedRunningRunsheetView)),
  'ar-b-runsheet-failed': dynamic(() => runsheet().then((m) => m.SavedFailedRunsheetView)),
};
