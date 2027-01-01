import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Version history renders (SPEC section 9) for /dev/v3/[render]: D10 at desktop, M40 on a phone, and restore results. */
export const historyFixtures: Record<string, ComponentType> = {
  D10: dynamic(() => screens().then((m) => m.D10VersionHistory)),
  'D10-song-key': dynamic(() => screens().then((m) => m.SongKeyHistory)),
  'D10-raw': dynamic(() => screens().then((m) => m.D10RawHistory)),
  'D10-partly': dynamic(() => screens().then((m) => m.D10PartlyRestored)),
  'D10-stopped': dynamic(() => screens().then((m) => m.D10StoppedRestore)),
  'D10-restored': dynamic(() => screens().then((m) => m.D10AllRestored)),
  'D10-fields': dynamic(() => screens().then((m) => m.D10FieldsRestored)),
  'D10-long': dynamic(() => screens().then((m) => m.D10LongRestore)),
  M40: dynamic(() => screens().then((m) => m.D10VersionHistory)),
};
