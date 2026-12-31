import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the fixtures import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Songs, the library (issue 669), at /dev/v3/S669-*. Made-up songs; nothing reads Rock. */
export const songsFixtures: Record<string, ComponentType> = {
  'S669-service': dynamic(() => screens().then((m) => m.ServiceOpen)),
  'S669-service-live': dynamic(() => screens().then((m) => m.ServiceOpenLive)),
  'S669-library': dynamic(() => screens().then((m) => m.Library)),
  'S669-library-editor': dynamic(() => screens().then((m) => m.LibraryEditor)),
  'S669-library-reader': dynamic(() => screens().then((m) => m.LibraryReader)),
  'S669-library-missing-key': dynamic(() => screens().then((m) => m.LibraryMissingKey)),
  'S669-library-key-g-last-sung': dynamic(() => screens().then((m) => m.LibraryKeyGLastSung)),
  'S669-library-archived': dynamic(() => screens().then((m) => m.LibraryArchived)),
  'S669-library-nothing-found': dynamic(() => screens().then((m) => m.LibraryNothingFound)),
  'S669-library-loading': dynamic(() => screens().then((m) => m.LibraryLoading)),
  'S669-library-error': dynamic(() => screens().then((m) => m.LibraryError)),
  'S669-library-empty': dynamic(() => screens().then((m) => m.LibraryEmpty)),
  'S669-library-offline': dynamic(() => screens().then((m) => m.LibraryOffline)),
  'S669-library-live': dynamic(() => screens().then((m) => m.LibraryLive)),
  'S669-library-usage-loading': dynamic(() => screens().then((m) => m.LibraryUsageLoading)),
  'S669-library-usage-error': dynamic(() => screens().then((m) => m.LibraryUsageError)),
  'S669-library-500': dynamic(() => screens().then((m) => m.LibraryFiveHundred)),
};
