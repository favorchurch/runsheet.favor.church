import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

const runsheet = () => import('./fixtures');

/** The saved runsheet (issue 624) before the service, while it runs, and after a failed read then, for /dev/v3/[render]. */
export const arrivalRunsheetFixtures: Record<string, ComponentType> = {
  'ar-b-runsheet': dynamic(() => runsheet().then((m) => m.SavedRunsheetView)),
  'ar-b-runsheet-live': dynamic(() => runsheet().then((m) => m.SavedRunningRunsheetView)),
  'ar-b-runsheet-failed': dynamic(() => runsheet().then((m) => m.SavedFailedRunsheetView)),
  'ar-b-runsheet-viewer': dynamic(() => runsheet().then((m) => m.SavedViewerRunsheetView)),
  'ar-b-runsheet-viewer-live': dynamic(() => runsheet().then((m) => m.SavedViewerRunningRunsheetView)),
  'ar-b-runsheet-viewer-failed': dynamic(() => runsheet().then((m) => m.SavedViewerFailedRunsheetView)),
  'ar-b-runsheet-offline': dynamic(() => runsheet().then((m) => m.SavedOfflineRunsheetView)),
  'ar-b-runsheet-viewer-offline': dynamic(() => runsheet().then((m) => m.SavedViewerOfflineRunsheetView)),
  'ar-b-runsheet-outdated': dynamic(() => runsheet().then((m) => m.SavedOutdatedRunsheetView)),
  'ar-b-runsheet-failed-outdated': dynamic(() => runsheet().then((m) => m.SavedFailedOutdatedRunsheetView)),
  'ar-b-runsheet-earlier': dynamic(() => runsheet().then((m) => m.SavedEarlierRunsheetView)),
  'ar-b-runsheet-fresh': dynamic(() => runsheet().then((m) => m.FreshRunsheetView)),
  'ar-b-runsheet-fresh-running': dynamic(() => runsheet().then((m) => m.FreshRunningRunsheetView)),
  'ar-b-runsheet-fresh-viewer': dynamic(() => runsheet().then((m) => m.FreshViewerRunsheetView)),
  'ar-b-runsheet-no-access': dynamic(() => runsheet().then((m) => m.NoAccessRunsheetView)),
  'ar-b-runsheet-deleted': dynamic(() => runsheet().then((m) => m.DeletedRunsheetView)),
  'ar-b-runsheet-rock-error': dynamic(() => runsheet().then((m) => m.RockErrorRunsheetView)),
  'ar-b-runsheet-draft': dynamic(() => runsheet().then((m) => m.DraftOfferedRunsheetView)),
};
