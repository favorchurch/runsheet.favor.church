import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { TableScene } from './tableScreens';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse.
const screen = (scene: TableScene): ComponentType =>
  dynamic(() => import('./tableScreens').then((m) => ({ default: () => <m.TableSceneScreen scene={scene} /> })));

/** The Table scenes of Save and Cancel (issue 542), named as the stamped pictures, for /dev/v3/S542-t-*. */
export const saveCancelTableFixtures: Record<string, ComponentType> = {
  'S542-t-rest': screen('rest'),
  'S542-t-changed': screen('changed'),
  'S542-t-saving': screen('saving'),
  'S542-t-saved': screen('saved'),
  'S542-t-failed': screen('failed'),
  'S542-t-partly': screen('partly'),
  'S542-t-conflict': screen('conflict'),
  'S542-t-review': screen('review'),
  'S542-t-leaving': screen('leaving'),
  'S542-t-found': screen('found'),
  'S542-t-offline': screen('offline'),
  'S542-t-live': screen('live'),
  'S542-t-roles': screen('roles'),
  'S542-t-cancelled': screen('cancelled'),
  'S542-t-readonly': screen('readonly'),
  'S542-t-unkept': screen('unkept'),
  'S542-t-deleted': screen('deleted'),
  'S542-t-invalid': screen('invalid'),
};
