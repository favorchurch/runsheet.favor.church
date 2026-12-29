import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

const runsheet = () => import('./fixtures');

/** The saved runsheet, before the service and while it runs (issue 624), for /dev/v3/[render]. */
export const arrivalRunsheetFixtures: Record<string, ComponentType> = {
  'ar-b-runsheet': dynamic(() => runsheet().then((m) => m.SavedRunsheetView)),
  'ar-b-runsheet-live': dynamic(() => runsheet().then((m) => m.SavedRunningRunsheetView)),
};
