import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { SceneId } from './data';

// Loaded on demand: the screen imports stylesheets, which Jest cannot parse.
const screen = (scene: SceneId): ComponentType =>
  dynamic(() => import('./screens').then((m) => ({ default: () => <m.ApplyScreen scene={scene} /> })));

/** Issue 308: the 20 stamped scenes of the apply line and sheet, on made-up data. */
export const applyFixtures: Record<string, ComponentType> = {
  'A308-timeline': screen('timeline'),
  'A308-bulk-edit': screen('bulk-edit'),
  'A308-compare': screen('compare'),
  'A308-live': screen('live'),
  'A308-one-change': screen('one-change'),
  'A308-other-day': screen('other-day'),
  'A308-all-ticked': screen('all-ticked'),
  'A308-unticked': screen('unticked'),
  'A308-nothing-ticked': screen('nothing-ticked'),
  'A308-long': screen('long'),
  'A308-phases': screen('phases'),
  'A308-none-fit': screen('none-fit'),
  'A308-loading': screen('loading'),
  'A308-error': screen('error'),
  'A308-applying': screen('applying'),
  'A308-applied': screen('applied'),
  'A308-failed': screen('failed'),
  'A308-dismissed': screen('dismissed'),
  'A308-offline': screen('offline'),
  'A308-viewer': screen('viewer'),
};
