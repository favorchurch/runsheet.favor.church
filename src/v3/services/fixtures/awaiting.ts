import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { withLook } from '@/v3/fixtures/look/withLook';

// Loaded on demand: the fixtures import stylesheets, which Jest cannot parse.
const load = () => import('./AwaitingFixtures');

/** Issue 625 (events without a runsheet) renders for /dev/v3/F625*. */
export const awaitingFixtures: Record<string, ComponentType> = {
  F625: dynamic(() => load().then((m) => m.AwaitingEditor)),
  'F625-classic': withLook('classic', dynamic(() => load().then((m) => m.AwaitingEditor))),
  F638: dynamic(() => load().then((m) => m.AwaitingOdd)),
  'F625-brisbane': dynamic(() => load().then((m) => m.AwaitingEditorBrisbane)),
  'F625-seoul': dynamic(() => load().then((m) => m.AwaitingEditorSeoul)),
  'F625-viewer': dynamic(() => load().then((m) => m.AwaitingViewer)),
  'F625-viewer-brisbane': dynamic(() => load().then((m) => m.AwaitingViewerBrisbane)),
  'F625-viewer-seoul': dynamic(() => load().then((m) => m.AwaitingViewerSeoul)),
};
