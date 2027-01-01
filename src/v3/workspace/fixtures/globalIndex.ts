import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { withLook } from '@/v3/fixtures/look/withLook';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse.
const screens = () => import('./global');

/** Issue 286 Global rundown renders, ids G286-<stamped render id>, for /dev/v3/[render]. */
export const globalRundownFixtures: Record<string, ComponentType> = {
  'G286-M07': dynamic(() => screens().then((m) => m.G286EditorEmpty)),
  'G286-M08': dynamic(() => screens().then((m) => m.G286Editor)),
  'G286-M12': dynamic(() => screens().then((m) => m.G286Staff)),
  'G286-M14': dynamic(() => screens().then((m) => m.G286Volunteer)),
  'G286-M15': dynamic(() => screens().then((m) => m.G286Denied)),
  'G286-D05': dynamic(() => screens().then((m) => m.G286Editor)),
  'G286-D06': dynamic(() => screens().then((m) => m.G286Volunteer)),
  'G286-D07': dynamic(() => screens().then((m) => m.G286Denied)),
  'G286-D09': dynamic(() => screens().then((m) => m.G286EditorEmpty)),
  'G286-T02': dynamic(() => screens().then((m) => m.G286Volunteer)),
  // Issue 543 C: the header mark.
  'F543-c-sheet-viewer': dynamic(() => screens().then((m) => m.F543SheetViewer)),
  'F543-c-sheet-viewer-classic': withLook('classic', dynamic(() => screens().then((m) => m.F543SheetViewer))),
  'F543-c-sheet-brisbane': dynamic(() => screens().then((m) => m.F543SheetBrisbane)),
  // Issue 601: Compare on a Global runsheet.
  'S601-global-compare': dynamic(() => screens().then((m) => m.S601GlobalCompare)),
  'F543-c-sheet-editor': dynamic(() => screens().then((m) => m.F543SheetEditor)),
};
