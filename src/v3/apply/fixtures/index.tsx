import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { withLook } from '@/v3/fixtures/look/withLook';
import type { SceneId } from './data';
import type { ApplyScreenProps } from './screens';

// Loaded on demand: the screen imports stylesheets, which Jest cannot parse.
const screen = (scene: SceneId, as?: Omit<ApplyScreenProps, 'scene'>): ComponentType =>
  dynamic(() => import('./screens').then((m) => ({ default: () => <m.ApplyScreen scene={scene} {...as} /> })));

/** A scene in the Classic look, which goes when the fixture does. */
const classic = (scene: SceneId, mark: string) => withLook('classic', screen(scene, { mark }));

/** Issue 308: the 20 stamped scenes of the apply line and sheet, and four for the visual review, on made-up data. */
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
  'A308-editor': screen('timeline', { mark: 'editor', editor: true }),
  'A308-classic-line': classic('timeline', 'classic-line'),
  'A308-classic-ticked': classic('all-ticked', 'classic-ticked'),
  'A308-classic-failed': classic('failed', 'classic-failed'),
};
