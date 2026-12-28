import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { withLook } from '@/v3/fixtures/look/withLook';

// Loaded on demand: the fixtures import stylesheets, which Jest cannot parse.
const load = () => import('./FilterFixtures');

/** Issue 543 B (Filter services) renders for /dev/v3/F543-b*. */
export const servicesFilterFixtures: Record<string, ComponentType> = {
  'F543-b': dynamic(() => load().then((m) => m.FilterDefault)),
  'F543-b-classic': withLook('classic', dynamic(() => load().then((m) => m.FilterDefault))),
  'F543-b-viewer': dynamic(() => load().then((m) => m.FilterViewer)),
  'F543-b-few': dynamic(() => load().then((m) => m.FilterFew)),
  'F543-b-empty': dynamic(() => load().then((m) => m.FilterEmpty)),
  'F543-b-error': dynamic(() => load().then((m) => m.FilterError)),
  'F543-b-loading': dynamic(() => load().then((m) => m.FilterLoading)),
  'F543-b-offline': dynamic(() => load().then((m) => m.FilterOffline)),
  'F543-b-largest': dynamic(() => load().then((m) => m.FilterLargest)),
  'F543-b-stream': dynamic(() => load().then((m) => m.FilterStream)),
  'F543-b-campus': dynamic(() => load().then((m) => m.FilterMultiCampus)),
  'F543-b-global': dynamic(() => load().then((m) => m.FilterGlobal)),
};
