import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the fixtures import stylesheets, which Jest cannot parse.
const load = () => import('./BatchFixtures');

/** Batch create renders (batch-addition SPEC section 12: B, BT and BD) for /dev/v3/[render]. */
export const batchFixtures: Record<string, ComponentType> = {
  B01: dynamic(() => load().then((m) => m.CreateForOptions)),
  B02: dynamic(() => load().then((m) => m.AllSessionsPreview)),
  B03: dynamic(() => load().then((m) => m.AllSessionsSomeExist)),
  B04: dynamic(() => load().then((m) => m.AllSessionsNothing)),
  B05: dynamic(() => load().then((m) => m.UpcomingPreview)),
  B06: dynamic(() => load().then((m) => m.UpcomingCountError)),
  B07: dynamic(() => load().then((m) => m.CreatingProgress)),
  B08: dynamic(() => load().then((m) => m.ResultCreated)),
  B09: dynamic(() => load().then((m) => m.ResultPartial)),
  B10: dynamic(() => load().then((m) => m.ResultNothing)),
  B11: dynamic(() => load().then((m) => m.OfflineOptions)),
  B12: dynamic(() => load().then((m) => m.GrowCourse)),
  B13: dynamic(() => load().then((m) => m.ServicesAfterBatch)),
  B14: dynamic(() => load().then((m) => m.UpcomingPreview)),
  B15: dynamic(() => load().then((m) => m.UpcomingTop)),
  BT01: dynamic(() => load().then((m) => m.AllSessionsSomeExist)),
  BD01: dynamic(() => load().then((m) => m.AllSessionsSomeExist)),
  BD02: dynamic(() => load().then((m) => m.UpcomingSix)),
  BD03: dynamic(() => load().then((m) => m.CreatingProgress)),
  BD04: dynamic(() => load().then((m) => m.ResultPartial)),
  BD05: dynamic(() => load().then((m) => m.ResultCreated)),
};
