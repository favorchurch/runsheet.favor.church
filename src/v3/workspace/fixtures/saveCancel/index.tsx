import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { CardsScene } from './screens';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse.
const screen = (scene: CardsScene): ComponentType =>
  dynamic(() => import('./screens').then((m) => ({ default: () => <m.CardsSceneScreen scene={scene} /> })));

/** The Cards scenes of Save and Cancel (issue 542), named as the stamped pictures, for /dev/v3/S542-c-*. */
export const saveCancelCardsFixtures: Record<string, ComponentType> = {
  'S542-c-new': screen('new'),
  'S542-c-changed': screen('changed'),
  'S542-c-saving': screen('saving'),
  'S542-c-saved': screen('saved'),
  'S542-c-failed': screen('failed'),
  'S542-c-partly': screen('partly'),
  'S542-c-conflict': screen('conflict'),
  'S542-c-leaving': screen('leaving'),
  'S542-c-found': screen('found'),
  'S542-c-live': screen('live'),
  'S542-c-cancelled': screen('cancelled'),
  'S542-c-reorder': screen('reorder'),
  'S542-c-readonly': screen('readonly'),
  'S542-c-unkept': screen('unkept'),
  'S542-c-invalid': screen('invalid'),
  'S542-x-compare': screen('compare'),
  'S542-x-compare-leaving': screen('compare-leaving'),
  // The same scene with its editor open, from the other service's column (right) and this one's (left).
  'S759-right': screen('compare-other'),
  'S759-left': screen('compare-own'),
  // A real device copy, for tests/save-cancel-542-device.
  'S542-device': dynamic(() => import('./device').then((m) => m.DeviceFixture)),
};
